from langchain_core.documents import Document as LangChainDocument
from langchain.embeddings.base import Embeddings
from qdrant_client import QdrantClient
from qdrant_client.http import models
from qdrant_client.http.exceptions import UnexpectedResponse
from qdrant_client.http.models import Distance, VectorParams, SparseVectorParams, SparseIndexParams, SparseVector
import os
import numpy as np
import threading
from typing import List, Dict, Tuple
from django.conf import settings
import logging
import traceback
import uuid
import hashlib
import time
import markdown as py_markdown
import re
from ..config import EMBED_BATCH_SIZE, QDRANT_UPSERT_BATCH_SIZE

# Set up logging
logging.basicConfig(level=logging.DEBUG)
logger = logging.getLogger(__name__)

# Require BGEM3FlagModel for hybrid embeddings
try:
    from FlagEmbedding import BGEM3FlagModel
    BGEM3_AVAILABLE = True
    logger.info("BGEM3FlagModel available - hybrid (dense + sparse) embeddings enabled")
except ImportError:
    BGEM3_AVAILABLE = False
    BGEM3FlagModel = None
    logger.error("BGEM3FlagModel not available; hybrid embeddings are required. Install FlagEmbedding and BGEM3 model files.")

qdrant_host = settings.QDRANT_HOST
qdrant_port = settings.QDRANT_PORT

def detect_lang_quick(text: str) -> str:
    """Lightweight script heuristic: returns km, en, or multi."""
    if not text:
        return 'en'
    khmer_count = sum(1 for ch in text if '\u1780' <= ch <= '\u17FF')
    latin_count = sum(1 for ch in text if ('a' <= ch.lower() <= 'z') or ch.isdigit() or ch == ' ')
    total = khmer_count + latin_count + 1e-6
    khmer_ratio = khmer_count / total
    latin_ratio = latin_count / total
    if khmer_count > 0 and latin_count > 0 and khmer_ratio >= 0.15 and latin_ratio >= 0.15:
        return 'multi'
    return 'km' if khmer_count > 0 else 'en'


def build_language_filter_values(query_language: str | None) -> List[str] | None:
    if not query_language:
        return None
    if query_language == "multi":
        return None
    return [query_language, "multi"]


def _ensure_chunk_html(html_value: str, fallback_text: str) -> str:
    html = (html_value or "").strip()
    text = (fallback_text or "").strip()

    def render_markdown_html(markdown_text: str) -> str:
        return py_markdown.markdown(
            markdown_text,
            extensions=["tables", "sane_lists", "nl2br"],
            output_format="html5",
        )

    def html_has_meaningful_text(html_text: str) -> bool:
        plain = re.sub(r"<[^>]+>", " ", html_text or "")
        plain = re.sub(r"\s+", " ", plain).strip()
        return bool(plain)

    if html:
        # Legacy payloads sometimes stored only an image fragment (<img>) in html.
        # In that case, rebuild full HTML from markdown/text and append the image fragment.
        if not text:
            return html
        if html_has_meaningful_text(html):
            return html
        try:
            rebuilt = render_markdown_html(text)
            if "<img" in html.lower() and html not in rebuilt:
                rebuilt = f"{rebuilt}\n{html}".strip()
            return rebuilt
        except Exception:
            logger.warning("Failed to rebuild chunk HTML from markdown; using stored html fragment")
            return html

    if not text:
        return ""

    try:
        return render_markdown_html(text)
    except Exception:
        logger.warning("Failed to render fallback chunk HTML from markdown text")
        return f"<p>{text}</p>"


class BGEM3EmbeddingFunction(Embeddings):
    """Wrapper for BGEM3FlagModel or SentenceTransformer to work with Qdrant"""

    def __init__(self, model_path: str):
        try:
            self.use_bgem3 = BGEM3_AVAILABLE
            if not self.use_bgem3 or BGEM3FlagModel is None:
                logger.error("BGEM3FlagModel is not available; hybrid embeddings are required. Install FlagEmbedding and provide BGEM3 model files at the configured path.")
                raise ImportError("BGEM3FlagModel is required for hybrid embeddings; ensure it is installed and available.")

            logger.info(f"Initializing BGEM3FlagModel from path: {model_path}")
            # BGEM3FlagModel auto-selects device (CUDA → MPS → CPU); overrides use_fp16=False on CPU
            self.model = BGEM3FlagModel(model_path, use_fp16=True)
            logger.info(f"BGEM3 model loaded from {model_path} (device={self.model.device})")
            # MPS Metal compiler pre-allocates buffers for max_length; cap at 512 to avoid OOM
            # (our chunks are ~256-500 tokens, so 512 is safe). Also use a small batch_size.
            if self.model.device.type == "mps":
                self._encode_kwargs = {"batch_size": 4, "max_length": 512}
            else:
                self._encode_kwargs = {}

        except Exception as e:
            logger.error(f"Error initializing embedding model: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        """Embed a list of documents - returns dense vectors only"""
        try:
            if not texts:
                logger.warning("Empty text list provided for embedding")
                return []

            valid_texts = [text for text in texts if text and isinstance(text, str)]
            dropped = len(texts) - len(valid_texts)
            if dropped:
                logger.warning(f"Filtered out {dropped} invalid texts (None/empty/non-str)")
            if not valid_texts:
                logger.error("No valid texts to embed")
                return []

            if self.use_bgem3:
                output = self.model.encode(valid_texts, return_dense=True, return_sparse=False, **self._encode_kwargs)
                dense_vecs = output.get("dense_vecs", [])
                result = [vec.tolist() if hasattr(vec, 'tolist') else vec for vec in dense_vecs]
            else:
                embeddings = self.model.encode(valid_texts, normalize_embeddings=True)
                result = embeddings.tolist() if hasattr(embeddings, 'tolist') else embeddings

            logger.debug(f"Successfully embedded {len(result)} documents with dense vectors")
            return result
        except Exception as e:
            logger.error(f"Error in embed_documents: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

    def embed_documents_hybrid(self, texts: List[str]) -> Tuple[List[List[float]], List[Dict]]:
        """Embed a list of documents - returns both dense and sparse vectors (BGEM3 only)"""
        try:
            if not texts:
                return [], []

            valid_texts = [text for text in texts if text and isinstance(text, str)]
            if not valid_texts:
                return [], []

            if self.use_bgem3:
                output = self.model.encode(valid_texts, return_dense=True, return_sparse=True, **self._encode_kwargs)

                dense_vecs = output.get("dense_vecs", [])
                lexical_weights = output.get("lexical_weights", [])

                dense_result = [vec.tolist() if hasattr(vec, 'tolist') else vec for vec in dense_vecs]

                sparse_result = []
                for j in range(len(valid_texts)):
                    sparse_dict = lexical_weights[j] if j < len(lexical_weights) else {}
                    sparse_indices = [int(k) for k in sparse_dict.keys()] if sparse_dict else []
                    sparse_values = list(sparse_dict.values()) if sparse_dict else []
                    sparse_result.append({"indices": sparse_indices, "values": sparse_values})
            else:
                # SentenceTransformer doesn't support sparse vectors
                embeddings = self.model.encode(valid_texts, normalize_embeddings=True)
                dense_result = embeddings.tolist() if hasattr(embeddings, 'tolist') else embeddings
                # Return empty sparse vectors
                sparse_result = [{"indices": [], "values": []} for _ in range(len(valid_texts))]

            logger.debug(f"Successfully embedded {len(dense_result)} documents with hybrid vectors")
            return dense_result, sparse_result
        except Exception as e:
            logger.error(f"Error in embed_documents_hybrid: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

    def embed_query(self, text: str) -> List[float]:
        """Embed a single query - returns dense vectors only"""
        try:
            if not text or not isinstance(text, str):
                logger.error(f"Invalid query text: {text}")
                raise ValueError("Query text must be a non-empty string")

            if self.use_bgem3:
                output = self.model.encode([text], return_dense=True, return_sparse=False)
                dense_vecs = output.get("dense_vecs", [])
                result = dense_vecs[0].tolist() if hasattr(dense_vecs[0], 'tolist') else dense_vecs[0]
            else:
                embedding = self.model.encode(text, normalize_embeddings=True)
                result = embedding.tolist() if hasattr(embedding, 'tolist') else embedding

            logger.debug(f"Query embedding: dim={len(result)}")
            return result
        except Exception as e:
            logger.error(f"Error in embed_query: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

    def embed_query_hybrid(self, text: str) -> Tuple[List[float], Dict]:
        """Embed a single query - returns both dense and sparse vectors (BGEM3 only)"""
        try:
            if not text or not isinstance(text, str):
                logger.error(f"Invalid query text: {text}")
                raise ValueError("Query text must be a non-empty string")

            if self.use_bgem3:
                output = self.model.encode([text], return_dense=True, return_sparse=True)
                
                dense_vecs = output.get("dense_vecs", [])
                lexical_weights = output.get("lexical_weights", [])

                dense_result = dense_vecs[0].tolist() if hasattr(dense_vecs[0], 'tolist') else dense_vecs[0]

                sparse_dict = lexical_weights[0] if lexical_weights else {}
                sparse_indices = [int(k) for k in sparse_dict.keys()] if sparse_dict else []
                sparse_values = list(sparse_dict.values()) if sparse_dict else []
                sparse_result = {"indices": sparse_indices, "values": sparse_values}
            else:
                # SentenceTransformer doesn't support sparse vectors
                embedding = self.model.encode(text, normalize_embeddings=True)
                dense_result = embedding.tolist() if hasattr(embedding, 'tolist') else embedding
                sparse_result = {"indices": [], "values": []}

            logger.debug(f"Query embedding hybrid: dense dim={len(dense_result)}, sparse terms={len(sparse_result.get('indices', []))}")
            return dense_result, sparse_result
        except Exception as e:
            logger.error(f"Error in embed_query_hybrid: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

class VectorStoreService:
    """Vector Store service using Qdrant"""

    _instance = None
    _lock = threading.Lock()

    def __new__(cls, *args, **kwargs):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
        return cls._instance

    def __init__(self):
        if not hasattr(self, '_initialized'):
            self._initialized = True

            self.collection_names: List[str] = []

            try:
                # Initialize embedding model with the env-configured BGE-M3 path.
                local_model_path = settings.BGE_M3_MODEL_PATH
                if not os.path.isabs(local_model_path):
                    local_model_path = os.path.join(str(settings.PROJECT_ROOT), local_model_path)
                logger.info(f"Loading BGE-M3 model from: {local_model_path}")

                # Check if BGE-M3 model exists, if not raise error
                if not os.path.exists(local_model_path):
                    raise FileNotFoundError(f"BGE-M3 model not found at: {local_model_path}")

                logger.info(f"Using BGE-M3 model: {local_model_path}")

                self.embedding = BGEM3EmbeddingFunction(local_model_path)

                # Test Qdrant connection
                logger.info(f"Connecting to Qdrant at {qdrant_host}:{qdrant_port}")
                self.client = QdrantClient(host=qdrant_host, port=int(qdrant_port))

                # Test the connection
                try:
                    self.client.get_collections()
                    logger.info("Qdrant connection successful")
                except Exception as e:
                    logger.error(f"Qdrant connection failed: {str(e)}")
                    raise

                # BM25 retriever removed - using pure semantic search with LLM query expansion
                # from .bm25_retriever import BM25RetrieverService
                # self.bm25_retriever = BM25RetrieverService()
                # logger.info("BM25 retriever initialized for hybrid search")

                self.load_collections()

            except Exception as e:
                logger.error(f"Error initializing VectorStoreService: {str(e)}")
                logger.error(f"Traceback: {traceback.format_exc()}")
                raise

    def load_collections(self):
        """Load any existing collections"""
        try:
            collections = self.client.get_collections()
            self.collection_names = [col.name for col in collections.collections]
            logger.info(f"Found {len(self.collection_names)} existing collections: {self.collection_names}")
        except Exception as e:
            logger.error(f"Error loading existing collections: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")

    def get_or_create_collection(self, collection_name: str):
        """Get existing collection or create new one with hybrid (dense + sparse) vectors"""
        try:
            # If collection exists, ensure it has vector configuration.
            # Only delete+recreate if the collection is truly misconfigured AND empty.
            if collection_name in self.collection_names:
                try:
                    col_info = self.client.get_collection(collection_name)

                    # Correct attribute path for Qdrant Python client:
                    # col_info.config.params.vectors holds the named-vector config dict.
                    # The legacy top-level 'vectors_config' attribute does NOT exist on
                    # CollectionInfo in modern client versions — reading it always returns
                    # None, which previously caused every upload to wipe the collection.
                    try:
                        vec_conf = col_info.config.params.vectors
                    except AttributeError:
                        vec_conf = getattr(col_info, 'vectors_config', None)

                    is_unconfigured = (
                        vec_conf is None
                        or (isinstance(vec_conf, dict) and len(vec_conf) == 0)
                    )

                    if is_unconfigured:
                        # Safety guard: never delete a collection that has existing data.
                        points_count = getattr(col_info, 'points_count', None)
                        if points_count is None:
                            # Older client versions nest this under result
                            points_count = getattr(
                                getattr(col_info, 'result', col_info), 'points_count', 0
                            )

                        if points_count and int(points_count) > 0:
                            logger.warning(
                                f"Collection '{collection_name}' has unexpected vec_conf but contains "
                                f"{points_count} points — skipping recreation to preserve data"
                            )
                        else:
                            logger.warning(
                                f"Collection '{collection_name}' has no vectors configured and is empty; "
                                f"deleting and recreating"
                            )
                            try:
                                self.client.delete_collection(collection_name)
                            except Exception as del_e:
                                logger.error(f"Failed to delete empty collection {collection_name}: {del_e}")
                            try:
                                self.collection_names.remove(collection_name)
                            except ValueError:
                                pass
                except Exception as inspect_e:
                    logger.warning(f"Could not inspect existing collection {collection_name}: {inspect_e}")

            if collection_name not in self.collection_names:
                use_hybrid = self.embedding.use_bgem3
                logger.info(f"Creating new collection {'with hybrid vectors' if use_hybrid else '(dense only)'}: {collection_name}")

                # Get embedding dimension
                test_dense, test_sparse = self.embedding.embed_query_hybrid("test")
                vector_size = len(test_dense)

                # Enforce hybrid-only collections (dense + sparse)
                has_sparse = True
                self.client.create_collection(
                    collection_name=collection_name,
                    vectors_config={
                        "dense": VectorParams(size=vector_size, distance=Distance.COSINE)
                    },
                    sparse_vectors_config={
                        "sparse": SparseVectorParams(index=SparseIndexParams())
                    }
                )
                self.collection_names.append(collection_name)
                logger.info(f"Created new collection: {collection_name} (sparse: {has_sparse})")
            return collection_name
        except Exception as e:
            logger.error(f"Error creating/getting collection {collection_name}: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise

    def add_chunk(self, chunks: List[LangChainDocument], file_type: str) -> bool:
        """Add document chunks to the collection with hybrid (dense + sparse) vectors"""
        try:
            if not chunks:
                logger.error("No chunks provided to add_chunk")
                return False

            logger.info(f"Adding {len(chunks)} chunks to collection {file_type} with hybrid vectors")

            add_started_at = time.perf_counter()
            collection_name = self.get_or_create_collection(str(file_type))
            logger.info(
                "Vector indexing collection ready: %s (elapsed=%.2fs)",
                collection_name,
                time.perf_counter() - add_started_at,
            )

            points = []
            for start in range(0, len(chunks), EMBED_BATCH_SIZE):
                batch = chunks[start : start + EMBED_BATCH_SIZE]
                batch_number = (start // EMBED_BATCH_SIZE) + 1
                batch_started_at = time.perf_counter()
                logger.info(
                    "Vector batch %s started: collection=%s chunk_range=%s-%s batch_size=%s",
                    batch_number,
                    collection_name,
                    start,
                    start + len(batch) - 1,
                    len(batch),
                )
                batch_points = self._build_points_for_batch(batch, start)
                points.extend(batch_points)
                logger.info(
                    "Vector batch %s points built: collection=%s points=%s elapsed=%.2fs",
                    batch_number,
                    collection_name,
                    len(batch_points),
                    time.perf_counter() - batch_started_at,
                )

            for start in range(0, len(points), QDRANT_UPSERT_BATCH_SIZE):
                batch_points = points[start : start + QDRANT_UPSERT_BATCH_SIZE]
                upsert_batch_number = (start // QDRANT_UPSERT_BATCH_SIZE) + 1
                self._upsert_points(collection_name, batch_points, upsert_batch_number)

            logger.info(
                "Successfully added %s chunks to collection %s (total_elapsed=%.2fs)",
                len(chunks),
                file_type,
                time.perf_counter() - add_started_at,
            )
            return True
        except Exception as e:
            logger.error(f"Error adding chunks: {str(e)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            return False

    def _normalize_chunk_identity(self, chunk: LangChainDocument, ordinal: int) -> tuple[str, int]:
        chunk_id = chunk.metadata.get("chunk_id")
        if not chunk_id:
            chunk_id = str(uuid.uuid4())
            logger.warning("Chunk missing chunk_id in metadata; generated fallback UUID")

        chunk_index = chunk.metadata.get("chunk_index")
        if chunk_index is None:
            chunk_index = ordinal
            chunk.metadata["chunk_index"] = chunk_index

        return str(chunk_id), int(chunk_index)

    def _build_point_id(self, chunk: LangChainDocument, chunk_id: str, chunk_index: int) -> str:
        source = chunk.metadata.get("source", "")
        page_number = chunk.metadata.get("page_number", chunk.metadata.get("page", 1))
        content_hash = hashlib.sha1(chunk.page_content.encode("utf-8")).hexdigest()
        stable_name = f"{source}:{page_number}:{chunk_index}:{chunk_id}:{content_hash}"
        return str(uuid.uuid5(uuid.NAMESPACE_URL, stable_name))

    def _build_payload(self, chunk: LangChainDocument, chunk_id: str, chunk_index: int) -> Dict:
        content_field = chunk.metadata.get("content") or chunk.page_content
        html_field = _ensure_chunk_html(chunk.metadata.get("html", ""), content_field)

        return {
            "page_content": chunk.page_content,
            "content": content_field,
            "html": html_field,
            "language": chunk.metadata.get("language", "unknown"),
            "chunk_id": chunk_id,
            "source": chunk.metadata.get("source", ""),
            "file_name": chunk.metadata.get("file_name", "PDF Document"),
            "page_number": chunk.metadata.get("page_number", chunk.metadata.get("page", 1)),
            "page_start": chunk.metadata.get("page_start", chunk.metadata.get("page_number", 1)),
            "page_end": chunk.metadata.get("page_end", chunk.metadata.get("page_number", 1)),
            "page_confidence": chunk.metadata.get("page_confidence", "medium"),
            "page_method": chunk.metadata.get("page_method", ""),
            "is_active": chunk.metadata.get("is_active", True),
            "header": chunk.metadata.get("header", ""),
            "header_level": chunk.metadata.get("header_level", 1),
            "chunk_index": chunk_index,
            "has_table": chunk.metadata.get("has_table", False),
            "extraction_method": chunk.metadata.get("extraction_method", ""),
        }

    def _build_points_for_batch(self, batch: List[LangChainDocument], batch_offset: int) -> List[models.PointStruct]:
        prepare_started_at = time.perf_counter()
        texts = []
        prepared = []

        for index, chunk in enumerate(batch):
            if not isinstance(chunk, LangChainDocument):
                raise TypeError(f"Chunk is not a LangChainDocument: {type(chunk)}")
            if not chunk.page_content or not isinstance(chunk.page_content, str):
                raise ValueError(f"Chunk has invalid page_content: {chunk.page_content}")

            chunk_id, chunk_index = self._normalize_chunk_identity(chunk, batch_offset + index)

            lang = chunk.metadata.get("language")
            if not lang:
                lang = detect_lang_quick(chunk.page_content)
                chunk.metadata["language"] = lang

            texts.append(chunk.page_content)
            prepared.append((chunk, chunk_id, chunk_index))

        logger.info(
            "Embedding batch start: chunk_offset=%s batch_size=%s prep_elapsed=%.2fs",
            batch_offset,
            len(prepared),
            time.perf_counter() - prepare_started_at,
        )
        embedding_started_at = time.perf_counter()
        dense_vecs, sparse_vecs = self.embedding.embed_documents_hybrid(texts)
        logger.info(
            "Embedding batch finished: chunk_offset=%s vectors=%s elapsed=%.2fs",
            batch_offset,
            len(dense_vecs),
            time.perf_counter() - embedding_started_at,
        )
        if len(dense_vecs) != len(prepared):
            raise ValueError(
                f"Embedding batch size mismatch: {len(dense_vecs)} vectors for {len(prepared)} chunks"
            )

        points_started_at = time.perf_counter()
        points = []
        for idx, (chunk, chunk_id, chunk_index) in enumerate(prepared):
            sparse_vec = sparse_vecs[idx] if idx < len(sparse_vecs) else {"indices": [], "values": []}
            vector_payload = {"dense": dense_vecs[idx]}
            if sparse_vec.get("indices"):
                vector_payload["sparse"] = SparseVector(
                    indices=sparse_vec["indices"],
                    values=sparse_vec["values"],
                )

            point = models.PointStruct(
                id=self._build_point_id(chunk, chunk_id, chunk_index),
                vector=vector_payload,
                payload=self._build_payload(chunk, chunk_id, chunk_index),
            )
            points.append(point)

        logger.info(
            "Point assembly finished: chunk_offset=%s points=%s elapsed=%.2fs",
            batch_offset,
            len(points),
            time.perf_counter() - points_started_at,
        )
        return points

    def _upsert_points(
        self,
        collection_name: str,
        points: List[models.PointStruct],
        batch_number: int | None = None,
    ) -> None:
        upsert_started_at = time.perf_counter()
        logger.info(
            "Qdrant upsert start: collection=%s batch=%s points=%s",
            collection_name,
            batch_number if batch_number is not None else "n/a",
            len(points),
        )
        try:
            self.client.upsert(collection_name=collection_name, points=points)
            logger.info(
                "Qdrant upsert finished: collection=%s batch=%s elapsed=%.2fs",
                collection_name,
                batch_number if batch_number is not None else "n/a",
                time.perf_counter() - upsert_started_at,
            )
        except UnexpectedResponse as e:
            err_str = str(e)
            logger.warning(f"Upsert failed, attempting retry: {err_str}")
            try:
                col_info = self.client.get_collection(collection_name)
                vec_config = getattr(col_info, 'vectors_config', None)
                existing_vector_name = None
                if isinstance(vec_config, dict) and len(vec_config) > 0:
                    existing_vector_name = list(vec_config.keys())[0]
                retry_points = []
                for point in points:
                    dense = point.vector.get('dense') if isinstance(point.vector, dict) else point.vector
                    new_vector_payload = {existing_vector_name: dense} if existing_vector_name else dense
                    retry_points.append(
                        models.PointStruct(id=point.id, vector=new_vector_payload, payload=point.payload)
                    )
                self.client.upsert(collection_name=collection_name, points=retry_points)
                logger.info(
                    "Upsert retry with existing vector name succeeded: collection=%s batch=%s elapsed=%.2fs",
                    collection_name,
                    batch_number if batch_number is not None else "n/a",
                    time.perf_counter() - upsert_started_at,
                )
            except Exception as retry_error:
                logger.error(f"Retry upsert failed: {retry_error}")
                raise

    def query_collection_hybrid(self, collection_name: str, query: str, k: int, query_language: str = None, source_filter: str = None, precomputed_vectors: tuple = None):
        """Run a hybrid prefetch+fusion query against a single collection using BGEM3.

        Filters are pushed down to the Qdrant query level (not post-processed in Python)
        so the returned `k` results are already filtered — you always get `k` relevant hits.

        Args:
            source_filter: When set, restricts results to chunks whose ``source``
                           payload field equals this value (the document UUID /
                           file_id).  This is the correct way to honour document
                           mentions so that all ``k`` slots come from that document.
            precomputed_vectors: Optional (dense, sparse) tuple to avoid re-embedding.

        Returns a list of hit objects (client-specific shapes) which include .payload and .score.
        """
        try:
            from qdrant_client.models import Prefetch, FusionQuery, Fusion

            # Build Qdrant-level filter: always require is_active=True + optional language
            must_conditions = [
                models.FieldCondition(
                    key="is_active",
                    match=models.MatchValue(value=True),
                )
            ]
            filter_values = build_language_filter_values(query_language)
            if filter_values:
                must_conditions.append(
                    models.FieldCondition(
                        key="language",
                        match=models.MatchAny(any=filter_values),
                    )
                )
            # Restrict to a single document when a mention is active
            if source_filter:
                must_conditions.append(
                    models.FieldCondition(
                        key="source",
                        match=models.MatchValue(value=str(source_filter)),
                    )
                )
            qdrant_filter = models.Filter(must=must_conditions)

            # Get dense + sparse query vectors (reuse precomputed if available)
            if precomputed_vectors:
                query_dense, query_sparse = precomputed_vectors
            else:
                query_dense, query_sparse = self.embedding.embed_query_hybrid(query)

            prefetchs = []
            # Dense prefetch with filter applied at candidate level
            prefetchs.append(Prefetch(
                query=query_dense,
                using="dense",
                limit=max(10, k * 2),
                filter=qdrant_filter,
            ))
            # Sparse prefetch only if available
            if isinstance(query_sparse, dict) and query_sparse.get("indices"):
                sparse_vec = SparseVector(
                    indices=query_sparse.get("indices", []),
                    values=query_sparse.get("values", []),
                )
                prefetchs.append(Prefetch(
                    query=sparse_vec,
                    using="sparse",
                    limit=max(10, k * 2),
                    filter=qdrant_filter,
                ))

            fusion_query = FusionQuery(fusion=Fusion.RRF)

            resp = self.client.query_points(
                collection_name=collection_name,
                prefetch=prefetchs,
                query=fusion_query,
                limit=k,
                with_payload=True,
                query_filter=qdrant_filter,
            )

            return getattr(resp, 'points', resp)

        except Exception as e:
            logger.error(f"Error in query_collection_hybrid: {e}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            return []

    def delete_chunk(self, chunk_ids: List[str], file_type: str) -> bool:
        """Delete specific chunks by their IDs"""
        try:
            collection_name = str(file_type)

            # Find point IDs that have the chunk_ids in payload
            point_ids_to_delete = []
            for chunk_id in chunk_ids:
                scroll_result = self.client.scroll(
                    collection_name=collection_name,
                    scroll_filter=models.Filter(
                        must=[
                            models.FieldCondition(
                                key="chunk_id",
                                match=models.MatchValue(value=chunk_id)
                            )
                        ]
                    ),
                    limit=1
                )
                for point in scroll_result[0]:
                    point_ids_to_delete.append(point.id)

            if point_ids_to_delete:
                # Delete points by IDs
                self.client.delete(
                    collection_name=collection_name,
                    points_selector=models.PointIdsList(points=point_ids_to_delete)
                )
                logger.info(f"Deleted {len(point_ids_to_delete)} points for chunks: {chunk_ids}")
            else:
                logger.warning(f"No points found for chunks: {chunk_ids}")
            return True
        except Exception as e:
            logger.error(f"Error deleting chunks: {str(e)}")
            return False

    def get_chunk_ids_by_file_id(self, file_id: str, file_type: str) -> List[str]:
        """Retrieve all chunk IDs associated with a specific file ID from a collection."""
        try:
            collection_name = str(file_type)

            # Query for points with matching source
            scroll_result = self.client.scroll(
                collection_name=collection_name,
                scroll_filter=models.Filter(
                    must=[
                        models.FieldCondition(
                            key="source",
                            match=models.MatchValue(value=file_id)
                        )
                    ]
                ),
                limit=10000  # Adjust as needed
            )

            chunk_ids = [point.payload.get('chunk_id', point.id) for point in scroll_result[0]]
            logger.info(f"Found {len(chunk_ids)} chunk IDs for file_id: {file_id}")
            return chunk_ids

        except Exception as e:
            logger.error(f"Error retrieving chunk IDs: {str(e)}")
            return []

    def find_file_ids_by_filename(self, file_name: str, collection_name: str) -> List[str]:
        """Find all distinct source UUIDs (file_ids) for active chunks with a given file_name.

        Used to detect duplicate uploads: if the same file_name already has active chunks
        in the collection, those old file_ids are returned so they can be deactivated
        before the new version is indexed.
        """
        try:
            if collection_name not in self.collection_names:
                return []
            scroll_result = self.client.scroll(
                collection_name=collection_name,
                scroll_filter=models.Filter(
                    must=[
                        models.FieldCondition(
                            key="file_name",
                            match=models.MatchValue(value=file_name),
                        ),
                        models.FieldCondition(
                            key="is_active",
                            match=models.MatchValue(value=True),
                        ),
                    ]
                ),
                limit=10000,
                with_payload=True,
            )
            file_ids: set = set()
            for point in scroll_result[0]:
                payload = getattr(point, 'payload', {}) or {}
                src = payload.get('source')
                if src:
                    file_ids.add(str(src))
            logger.info(f"find_file_ids_by_filename '{file_name}' → {len(file_ids)} existing file_id(s)")
            return list(file_ids)
        except Exception as e:
            logger.error(f"find_file_ids_by_filename error for '{file_name}': {e}")
            return []

    def deactivate_document(self, file_id: str, file_type: str):
        """Mark all chunks for file_id as is_active=False in-place.

        Previously this method moved chunks to a separate 'inactive' collection.
        That approach caused data loss because the inactive collection had a different
        vector configuration (Default 1024 Cosine) from active collections (named
        dense+sparse vectors) — Qdrant would silently reject the upsert while the
        subsequent delete still ran, wiping the source chunks permanently.

        The new approach keeps chunks in their original collection and simply
        sets is_active=False via set_payload.  The is_active=True filter in every
        query already ensures inactive chunks are never retrieved.
        """
        try:
            if not file_id or not file_type:
                logger.error(f"Invalid parameters: file_id={file_id}, file_type={file_type}")
                return False

            source_collection = str(file_type)

            # Locate the collection that holds this document
            if source_collection not in self.collection_names:
                logger.warning(
                    f"Collection '{source_collection}' not found. "
                    f"Searching all collections for file_id={file_id}"
                )
                source_collection = None
                for col in self.collection_names:
                    if col in ("inactive", "history", "history_inactive"):
                        continue
                    try:
                        probe = self.client.scroll(
                            collection_name=col,
                            scroll_filter=models.Filter(
                                must=[models.FieldCondition(
                                    key="source",
                                    match=models.MatchValue(value=file_id)
                                )]
                            ),
                            limit=1,
                        )
                        if probe[0]:
                            source_collection = col
                            break
                    except Exception:
                        continue

                if not source_collection:
                    logger.warning(f"Document {file_id} not found in any collection — skipping deactivation")
                    return True  # Not an error

            # Scroll to collect point IDs (no vectors needed — no copy is made)
            scroll_result = self.client.scroll(
                collection_name=source_collection,
                scroll_filter=models.Filter(
                    must=[models.FieldCondition(
                        key="source",
                        match=models.MatchValue(value=file_id)
                    )]
                ),
                limit=10000,
                with_payload=False,
                with_vectors=False,
            )

            if not scroll_result[0]:
                logger.warning(f"No chunks found for file_id={file_id}")
                return True

            point_ids = [p.id for p in scroll_result[0]]
            logger.info(f"Deactivating {len(point_ids)} chunks for file_id={file_id} in '{source_collection}'")

            # Set is_active=False in-place — safe, no vector copy, no data loss
            self.client.set_payload(
                collection_name=source_collection,
                payload={"is_active": False},
                points=point_ids,
            )

            logger.info(f"Deactivated {len(point_ids)} chunks for file {file_id}")
            return True

        except Exception as e:
            logger.error(f"Error deactivating document: {str(e)}")
            return False

    def activate_document(self, file_id: str):
        """Set is_active=True for all chunks belonging to file_id.

        Primary path: chunks live in their original collection with is_active=False
        (the new in-place deactivation approach) → set_payload is_active=True.

        Fallback path: chunks were previously moved to the 'inactive' collection
        (old approach) → copy back to original collection and delete from inactive.
        """
        try:
            if not file_id:
                logger.error(f"Invalid file_id: {file_id}")
                return False

            activated = 0

            # ── Primary path: set_payload in each active collection ──────────
            for col in self.collection_names:
                if col in ("inactive", "history", "history_inactive"):
                    continue
                try:
                    scroll_result = self.client.scroll(
                        collection_name=col,
                        scroll_filter=models.Filter(
                            must=[
                                models.FieldCondition(
                                    key="source",
                                    match=models.MatchValue(value=file_id)
                                ),
                                models.FieldCondition(
                                    key="is_active",
                                    match=models.MatchValue(value=False)
                                ),
                            ]
                        ),
                        limit=10000,
                        with_payload=False,
                        with_vectors=False,
                    )
                    if scroll_result[0]:
                        point_ids = [p.id for p in scroll_result[0]]
                        self.client.set_payload(
                            collection_name=col,
                            payload={"is_active": True},
                            points=point_ids,
                        )
                        activated += len(point_ids)
                        logger.info(f"Re-activated {len(point_ids)} chunks in '{col}' for file_id={file_id}")
                except Exception as col_err:
                    logger.warning(f"activate_document: error scanning '{col}': {col_err}")

            if activated > 0:
                logger.info(f"Activated {activated} chunks for file {file_id}")
                return True

            # ── Fallback path: chunks in the legacy 'inactive' collection ────
            inactive_collection = "inactive"
            if inactive_collection not in self.collection_names:
                logger.warning(f"No chunks found for file_id={file_id} in any collection")
                return False

            scroll_result = self.client.scroll(
                collection_name=inactive_collection,
                scroll_filter=models.Filter(
                    must=[models.FieldCondition(
                        key="source",
                        match=models.MatchValue(value=file_id)
                    )]
                ),
                limit=10000,
                with_vectors=True,
            )

            if not scroll_result[0]:
                logger.warning(f"No chunks found in inactive collection for file_id={file_id}")
                return False

            points_by_type: dict = {}
            ids_to_delete = []

            for point in scroll_result[0]:
                if point.vector is None:
                    continue
                payload = point.payload or {}
                file_type = payload.get("file_type", "unknown")
                payload["is_active"] = True

                # Normalize vector
                vec = point.vector
                if isinstance(vec, np.ndarray):
                    vec = vec.tolist()
                elif isinstance(vec, dict):
                    vec = {k: v.tolist() if isinstance(v, np.ndarray) else v for k, v in vec.items()}

                new_point = models.PointStruct(
                    id=str(uuid.uuid4()),
                    vector=vec,
                    payload=payload,
                )
                points_by_type.setdefault(file_type, []).append(new_point)
                ids_to_delete.append(point.id)

            total_moved = 0
            for file_type, points in points_by_type.items():
                target = self.get_or_create_collection(file_type)
                self.client.upsert(collection_name=target, points=points)
                total_moved += len(points)

            if ids_to_delete:
                self.client.delete(
                    collection_name=inactive_collection,
                    points_selector=models.PointIdsList(points=ids_to_delete),
                )

            logger.info(f"Activated {total_moved} chunks (from legacy inactive) for file {file_id}")
            return True

        except Exception as e:
            logger.error(f"Error activating document: {str(e)}")
            return False
