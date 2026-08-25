from .vector_store import VectorStoreService
from langchain_ollama import ChatOllama
from .document_loader import DocumentLoaderService
from django.conf import settings
from sentence_transformers import util
import torch
from qdrant_client import QdrantClient
from qdrant_client.http import models
from langchain_core.messages import HumanMessage
from langchain_core.documents import Document as LangChainDocument
import os
import uuid
import time
import requests
import numpy as np
import logging
import json
from typing import List, Dict, Any, Optional
import re
import psutil
_CONN_REFUSED_MARKERS = ("Connection refused", "ECONNREFUSED", "Errno 61", "Errno 111", "Connection reset")

def _is_ollama_unavailable(exc: Exception) -> bool:
    """Return True when the exception is a low-level connection failure to Ollama."""
    msg = str(exc)
    return any(m in msg for m in _CONN_REFUSED_MARKERS)



def cleanup_bold_colon(text: str) -> str:
    """
    Clean up markdown bold colon patterns that appear in table cells.
    Examples:
      '**text**:**' -> 'text:'
      '**text** :**' -> 'text:'
      '**:**' -> ':'
      '** :**' -> ':'
      '**?**' -> '?' (Khmer colon)
      '**?**:' -> '?' (Khmer colon with regular colon)
    """
    if not text:
        return text
    # Replace **:** or ** :** with just :
    text = re.sub(r'\*\*\s*:\*\*', ':', text)
    text = re.sub(r'\*\*\s*:\s*\*\*', ':', text)
    # Replace **text**:** or **text** :** with text:
    text = re.sub(r'\*\*([^*]+)\*\*\s*:\*\*', r'\1:', text)
    text = re.sub(r'\*\*([^*]+)\*\*\s*:\s*\*\*', r'\1:', text)
    # Normalize malformed "quad-bold" wrappers: ****text**** -> **text**
    text = re.sub(r'\*{4}([^*]+)\*{4}', r'**\1**', text)

    # Replace bold Khmer punctuation only (":"/"៖"), without touching normal bold text.
    text = re.sub(r'\*\*\s*[:៖]\s*\*\*', '៖', text)
    text = re.sub(r'\*\*\s*[:៖]\s*\*\*\s*:', '៖', text)
    return text
# Production optimization: Limit numpy threads to prevent memory bloat
os.environ['OMP_NUM_THREADS'] = '2'
os.environ['MKL_NUM_THREADS'] = '2'
os.environ['OPENBLAS_NUM_THREADS'] = '2'
import gc
import threading
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

qdrant_host = settings.QDRANT_HOST
qdrant_port = settings.QDRANT_PORT
BASE_BACKEND_URL = settings.DJANGO_HOST_URL
from .token_logger import TokenLogger

# Add logging configuration
logger = logging.getLogger(__name__)




def build_media_url(path: str) -> str:
    """Normalize a stored media path into a browser-consumable URL."""
    if not path:
        return path
    if re.match(r"^https?://", path):
        return path

    normalized_path = path.lstrip("/")
    media_url = (settings.MEDIA_URL or "").rstrip("/")
    if media_url:
        if normalized_path.startswith(media_url.lstrip("/")):
            return f"/{normalized_path}"
        return f"{media_url}/{normalized_path}"
    return f"/{normalized_path}"


def normalize_image_urls(images: Optional[List[str]]) -> List[str]:
    """Return unique image URLs while preserving order."""
    if not images:
        return []

    seen = set()
    normalized = []
    for image in images:
        if not image:
            continue
        url = build_media_url(str(image).strip())
        if not url or url in seen:
            continue
        seen.add(url)
        normalized.append(url)
    return normalized


def extract_markdown_image_urls(text: str) -> List[str]:
    """Extract image URLs from markdown image syntax."""
    if not text:
        return []
    matches = re.findall(r'!\[[^\]]*\]\(([^)]+)\)', text)
    return normalize_image_urls(matches)


def ensure_image_markdown(text: str, image_urls: Optional[List[str]]) -> str:
    """Append missing markdown image refs so the frontend can render images."""
    normalized_images = normalize_image_urls(image_urls)
    if not normalized_images:
        return text

    existing_images = set(extract_markdown_image_urls(text))
    missing_images = [url for url in normalized_images if url not in existing_images]
    if not missing_images:
        return text

    image_markdown = "\n\n".join(
        f"![Document image {index + 1}]({url})"
        for index, url in enumerate(missing_images)
    )
    if not text:
        return image_markdown
    return f"{text.rstrip()}\n\n{image_markdown}"


def is_header_like_query(text: str) -> bool:
    """
    True when ``text`` looks like a pasted document header/title rather than
    a natural-language question — e.g. "Physical Security and Environmental
    Controls" — so callers can treat it more leniently (auto-accept in query
    verification, pull extra same-doc chunks when the top chunk is header-only).
    """
    normalized = re.sub(r'^\s*\([^)]*\)\s*\|\s*', '', (text or '').strip())
    normalized = re.sub(r'\s+', ' ', normalized).strip(" -:|")
    words = [w for w in re.split(r'\s+', normalized) if w]
    if not normalized or len(words) > 7:
        return False

    alpha_words = [w for w in words if re.search(r'[A-Za-z]', w)]
    title_like_words = [w for w in alpha_words if w[:1].isupper()]
    return bool(alpha_words and len(title_like_words) >= max(2, len(alpha_words) - 1))


def parse_history_json(raw: str, context: str) -> Optional[Any]:
    """
    Parse a JSON blob stored in history metadata, tolerating the single-quoted
    (Python-repr-style) format some older records were saved in. Returns None
    — logging why — when neither the raw nor the quote-fixed text parses.
    """
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        logger.warning(f"Attempting to fix malformed data in history ({context}): {raw}")
        fixed = raw.replace("'", '"')
        try:
            return json.loads(fixed)
        except json.JSONDecodeError as e:
            logger.error(f"Failed to fix and parse data from history metadata ({context}): {e}, content: {raw}")
            return None


def format_answer_chunk(chunk: Dict[str, Any], chunk_text: Optional[str] = None) -> str:
    """Render a retrieved chunk for answer display while preserving image block placement."""
    text = (chunk_text if chunk_text is not None else chunk.get("text", "")) or ""
    text = text.strip()
    header = (chunk.get("header") or "").strip()
    content_type = str(chunk.get("content_type") or "text").strip().lower()
    image_urls = normalize_image_urls(chunk.get("images", []))

    if content_type == "image" and image_urls:
        image_alt_text = (chunk.get("image_alt_text") or "").strip()
        label = image_alt_text or header or "Document image"
        image_markdown = "\n\n".join(
            f"![{label}]({url})"
            for url in image_urls
        )

        parts = []
        if header and header != "Content":
            parts.append(f"**{header}**")
        parts.append(image_markdown)
        return "\n\n".join(part for part in parts if part)

    if header and header != "Content":
        body = re.sub(r'^#+\s*' + re.escape(header) + r'\s*\n*', '', text, count=1)
        if body.lstrip().startswith(header):
            body = body.lstrip()[len(header):].lstrip('\n').lstrip()
        return f"**{header}**\n\n{body.strip()}" if body.strip() else f"**{header}**"

    return text


def strip_mention_prefix(text: str) -> str:
    """Remove any leading frontend document mention prefixes before retrieval."""
    if not text:
        return text

    cleaned = text.strip()
    while True:
        updated = re.sub(r'^\s*\(@[^)]*\)\s*\|\s*', '', cleaned).strip()
        if updated == cleaned:
            return cleaned
        cleaned = updated



class MemoryManager:
    """Monitor and manage system memory for production under concurrent load"""

    # Raised thresholds for 200+ concurrent users — avoid over-aggressive cleanup
    MEMORY_THRESHOLD = 87       # percentage – start cleanup at 87%
    CRITICAL_THRESHOLD = 93     # percentage – critical level at 93%
    GPU_CLEANUP_THRESHOLD_GB = 28  # GB – trigger GPU cleanup when VRAM exceeds this (RTX 5090 32GB)

    # Singleton + concurrency guards
    _instance = None
    _last_cleanup_time = 0
    _cleanup_cooldown = 30       # seconds between cleanups (raised for concurrent load)
    _gpu_cleanup_lock = threading.Lock()
    _gpu_cleanup_in_progress = False

    @staticmethod
    def check_memory():
        ram = psutil.virtual_memory()
        return ram.percent

    @staticmethod
    def check_gpu_memory():
        try:
            if torch.cuda.is_available():
                gpu_memory = torch.cuda.memory_allocated() / (1024 ** 3)
                gpu_memory_cached = torch.cuda.memory_reserved() / (1024 ** 3)
                return gpu_memory, gpu_memory_cached
            elif torch.backends.mps.is_available():
                gpu_memory = torch.mps.current_allocated_memory() / (1024 ** 3)
                return gpu_memory, 0
            return 0, 0
        except Exception:
            return 0, 0

    @staticmethod
    def force_cleanup():
        try:
            gc.collect()
            import sys
            if hasattr(sys, '_clear_type_cache'):
                sys._clear_type_cache()
            import importlib
            importlib.invalidate_caches()
            return True
        except Exception as e:
            logging.warning(f"Memory cleanup warning: {e}")
            return False

    @staticmethod
    def force_gpu_cleanup():
        if not torch.cuda.is_available() and not torch.backends.mps.is_available():
            return False

        if not MemoryManager._gpu_cleanup_lock.acquire(blocking=False):
            logging.debug("GPU cleanup skipped – another thread is already cleaning")
            return False

        try:
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
                if hasattr(torch.cuda, 'reset_peak_memory_stats'):
                    torch.cuda.reset_peak_memory_stats()
            elif torch.backends.mps.is_available():
                torch.mps.empty_cache()
            return True
        except Exception as e:
            logging.warning(f"GPU cleanup warning: {e}")
            return False
        finally:
            MemoryManager._gpu_cleanup_lock.release()

    @staticmethod
    def should_cleanup(force: bool = False):
        import time
        if force:
            return MemoryManager.check_memory() > MemoryManager.MEMORY_THRESHOLD
        time_since_last = time.time() - MemoryManager._last_cleanup_time
        if time_since_last < MemoryManager._cleanup_cooldown:
            return False
        return MemoryManager.check_memory() > MemoryManager.MEMORY_THRESHOLD

    @staticmethod
    def should_critical_cleanup():
        return MemoryManager.check_memory() > MemoryManager.CRITICAL_THRESHOLD

    @staticmethod
    def get_memory_status():
        ram = psutil.virtual_memory()
        gpu_used, gpu_cached = MemoryManager.check_gpu_memory()
        return {
            'ram_percent': ram.percent,
            'ram_used_gb': ram.used / (1024 ** 3),
            'ram_total_gb': ram.total / (1024 ** 3),
            'gpu_memory_used_gb': gpu_used,
            'gpu_memory_cached_gb': gpu_cached,
            'needs_cleanup': MemoryManager.should_cleanup(),
            'needs_critical_cleanup': MemoryManager.should_critical_cleanup()
        }

class OllamaConnectionManager:
    """Manage Ollama connections with retry logic"""
    def __init__(self, model: str, timeout: int = 30, max_retries: int = 3):
        self.model = model
        self.timeout = timeout
        self.max_retries = max_retries
        self.session = self._create_session()

    def _create_session(self):
        """Create requests session with retry strategy"""
        session = requests.Session()
        retry_strategy = Retry(
            total=self.max_retries,
            backoff_factor=1,
            status_forcelist=[429, 500, 502, 503, 504],
            allowed_methods=["GET", "POST"]
        )
        adapter = HTTPAdapter(max_retries=retry_strategy)
        session.mount("http://", adapter)
        session.mount("https://", adapter)
        return session

class ResponseGenerationService:
    """ RAG Service for question answering using retrieved chunks"""

    def __init__(self):
        if not hasattr(self, '_initialized'):
            self._initialized = True
            try:
                self.vector_service = VectorStoreService()
            except Exception as e:
                logger.error(f"Error initializing VectorStoreService: {e}")
                self.vector_service = None
            self.document_loader = DocumentLoaderService()
            self.token_logger = TokenLogger("logdata/token_usage.csv")


            # Add logging configuration
            logging.basicConfig(level=logging.INFO)

            # Database customized
            self.client = QdrantClient(host=qdrant_host, port=int(qdrant_port))

            self.history_collection_name = "history"
            self.inactive_history_collection_name = "history_inactive"

            # Create history collection if it doesn't exist
            try:
                self.client.get_collection(self.history_collection_name)
            except Exception:
                # Collection doesn't exist, create it
                try:
                    if self.vector_service and getattr(self.vector_service, 'embedding', None):
                        test_embedding = self.vector_service.embedding.embed_query("test")
                        vector_size = len(test_embedding)
                        self.client.create_collection(
                            collection_name=self.history_collection_name,
                            vectors_config=models.VectorParams(size=vector_size, distance=models.Distance.COSINE),
                        )
                    else:
                        logger.warning("Embedding not available - skipping history collection creation for now.")
                except Exception as e:
                    logger.warning(f"Could not create history collection now: {e}. Will attempt later when embeddings are available.")

            # Create inactive history collection if it doesn't exist
            try:
                self.client.get_collection(self.inactive_history_collection_name)
            except Exception:
                # Collection doesn't exist, create it
                try:
                    if self.vector_service and getattr(self.vector_service, 'embedding', None):
                        test_embedding = self.vector_service.embedding.embed_query("test")
                        vector_size = len(test_embedding)
                        self.client.create_collection(
                            collection_name=self.inactive_history_collection_name,
                            vectors_config=models.VectorParams(size=vector_size, distance=models.Distance.COSINE),
                        )
                    else:
                        logger.warning("Embedding not available - skipping inactive history collection creation for now.")
                except Exception as e:
                    logger.warning(f"Could not create inactive history collection now: {e}. Will attempt later when embeddings are available.")

            # Note: For history, we'll use direct Qdrant operations

            # Initialize Ollama connection manager
            self.ollama_manager = OllamaConnectionManager(settings.OLLAMA_MODEL)
            self.llm = ChatOllama(
                model=settings.OLLAMA_MODEL,
                base_url=settings.OLLAMA_BASE_URL,
                temperature=settings.OLLAMA_TEMPERATURE,
                num_ctx=settings.OLLAMA_NUM_CTX,
                num_predict=settings.OLLAMA_NUM_PREDICT,
                timeout=120,
                keep_alive="5m",
            )
            logger.info(
                f"Ollama LLM initialized successfully with model: {settings.OLLAMA_MODEL}, "
                f"num_ctx={settings.OLLAMA_NUM_CTX}, num_predict={settings.OLLAMA_NUM_PREDICT}"
            )
            self.followup_llm = ChatOllama(
                model=settings.OLLAMA_MODEL,
                base_url=settings.OLLAMA_BASE_URL,
                temperature=0.7,
                num_ctx=settings.OLLAMA_FOLLOWUP_NUM_CTX,
                num_predict=settings.OLLAMA_FOLLOWUP_NUM_PREDICT,
                timeout=120,
                keep_alive="5m",
            )
            logger.info(
                f"Follow-up LLM initialized with temperature=0.7, "
                f"num_ctx={settings.OLLAMA_FOLLOWUP_NUM_CTX}, num_predict={settings.OLLAMA_FOLLOWUP_NUM_PREDICT}"
            )
            self._followup_llm_retry_after_ts = 0.0

            # Initialize AgenticRAG (primary retrieval path)
            self.agentic_rag = None
            try:
                from ..config import AGENTIC_RAG_ENABLED
                if AGENTIC_RAG_ENABLED and self.vector_service:
                    from ..agent import AgenticRAG
                    self.agentic_rag = AgenticRAG(self.vector_service, self.llm)
                    logger.info("[AgenticRAG] Ready")
                else:
                    logger.info("[AgenticRAG] Disabled - retrieval will return no results")
            except Exception as _rag_init_err:
                logger.error(f"[AgenticRAG] Init failed: {_rag_init_err}")
                self.agentic_rag = None


    @staticmethod
    def _contains_thai_characters(text: str) -> bool:
        return bool(text and re.search(r"[\u0E00-\u0E7F]", text))

    def _sanitize_followup_questions(self, suggestions: list, count: int) -> list:
        cleaned = []
        blocked = 0

        for suggestion in suggestions or []:
            question_text = str(suggestion).strip().strip("\"'")
            if not question_text:
                continue
            # Strip "Q1:", "Question 2:", etc. prefixes
            question_text = re.sub(r'^(Q|Question)\s*\d+\s*[\.:\)]\s*', '', question_text).strip()
            if self._contains_thai_characters(question_text):
                blocked += 1
                continue
            if len(question_text) <= 3:
                continue
            cleaned.append(question_text)
            if len(cleaned) >= count:
                break

        if blocked:
            logger.info(f"Blocked {blocked} Thai follow-up suggestion(s)")

        return cleaned

    @staticmethod
    def _is_no_info_followup_context(question: str, top_answers: list) -> bool:
        no_info_markers = (
            "no relevant information found",
            "រកមិនឃើញព័ត៌មានពាក់ព័ន្ធទេ",
            "[no_info]",
        )

        def _has_marker(value: object) -> bool:
            text = str(value or "").strip().lower()
            if not text:
                return False
            return any(marker in text for marker in no_info_markers)

        if _has_marker(question):
            return True

        for ans in top_answers or []:
            if isinstance(ans, dict):
                fields = [ans.get("text"), ans.get("header"), ans.get("title")]
            else:
                fields = [ans]

            for field in fields:
                if _has_marker(field):
                    return True

        return False

    def _generate_followup_questions(
        self, question: str, top_answers: list, count: int, language: str
    ) -> list:
        """
        Generate follow-up questions using LLM from chunk header + content (up to 200 words).
        Each candidate is formatted as:  [Header]\n<first 200 words of content>
        The LLM uses this material to generate relevant follow-up questions in the
        same language as the original query.
        """
        try:
            if not question or count <= 0:
                return []

            if self._is_no_info_followup_context(question, top_answers):
                logger.info("Skipping follow-up generation for no-relevance response context")
                return []

            now = time.time()
            retry_after_ts = getattr(self, "_followup_llm_retry_after_ts", 0.0)
            if now < retry_after_ts:
                return []

            if self._contains_thai_characters(question):
                logger.info("Skipping follow-up generation because the user question contains Thai characters")
                return []

            # Detect language directly from the question for accuracy.
            # 'multi' means mixed/Khmer-dominant treat it as Khmer (same as outer scope).
            detected = self.document_loader.detect_languages(question)
            km = detected in ('km', 'multi')
            lang_name = "Khmer" if km else "English"

            # -- Build context blocks: header + 500-word snippet ---------------
            context_blocks = []
            for ans in (top_answers or [])[:max(count + 2, 6)]:
                if not isinstance(ans, dict):
                    continue

                header = (ans.get('header') or '').strip()
                text = (ans.get('text') or '').strip()

                # Truncate text to ~500 words
                words = text.split()
                snippet = ' '.join(words[:500])

                if header or snippet:
                    block = f"[{header}]\n{snippet}" if header else snippet
                    context_blocks.append(block)

            if not context_blocks:
                logger.warning("No context blocks for follow-up generation")
                return []

            context_text = "\n\n---\n\n".join(context_blocks)

            prompt = (
                f"Based on the document sections below, generate {count} short follow-up questions "
                f"in {lang_name} that a user might want to ask next.\n\n"
                f"Document sections:\n{context_text}\n\n"
                f"Return ONLY a JSON array of strings like [\"question1\", \"question2\"]. "
                f"Do NOT extract or repeat text from the document sections. "
                f"Invent new questions a user would naturally ask next about this topic. "
                f"No extra text."
            )

            logger.info(f"Generating {count} follow-up questions via LLM (lang={language})")
            llm_for_followup = getattr(self, "followup_llm", self.llm)
            retry_delays = [3, 5]
            for attempt, delay in enumerate([0] + retry_delays):
                if delay:
                    logger.info(f"Follow-up LLM retrying after {delay}s delay (attempt {attempt})...")
                    time.sleep(delay)
                try:
                    resp = llm_for_followup.invoke([HumanMessage(content=prompt)])
                    break
                except Exception as exc:
                    if not _is_ollama_unavailable(exc) or attempt == len(retry_delays):
                        raise
            resp_text = (resp.content or "").strip()

            # -- Parse LLM output ----------------------------------------------
            # Strip <think>...</think> blocks produced by reasoning/thinking models
            resp_text = re.sub(r'<think>.*?</think>', '', resp_text, flags=re.DOTALL | re.IGNORECASE).strip()

            # Strip markdown fences
            resp_text = re.sub(r'^```(?:json)?\s*', '', resp_text, flags=re.IGNORECASE)
            resp_text = re.sub(r'\s*```$', '', resp_text).strip()

            logger.debug(f"Follow-up LLM raw output (after cleanup): {resp_text[:300]}")

            def _extract_json_array(text: str) -> list:
                text = text.strip()
                # Find the first [
                start = text.find('[')
                if start == -1:
                    return []
                # Try each ] from last to first to find the longest valid array
                text_from_bracket = text[start:]
                for end in range(len(text_from_bracket) - 1, -1, -1):
                    if text_from_bracket[end] == ']':
                        candidate = text_from_bracket[:end + 1]
                        try:
                            parsed = json.loads(candidate)
                            if isinstance(parsed, list) and parsed:
                                return parsed
                        except Exception:
                            continue
                # Try 3: same but with repaired quotes (truncated last string)
                for end in range(len(text_from_bracket) - 1, -1, -1):
                    if text_from_bracket[end] == ']':
                        continue
                    candidate = text_from_bracket[:end + 1] + ']'
                    try:
                        parsed = json.loads(candidate)
                        if isinstance(parsed, list) and parsed:
                            return parsed
                    except Exception:
                        continue
                return []

            parsed_list = _extract_json_array(resp_text)
            if parsed_list:
                logger.debug(f"Parsed JSON list: {len(parsed_list)} items: {[str(q)[:50] for q in parsed_list]}")
                result = self._sanitize_followup_questions(parsed_list, count)
                logger.debug(f"After sanitize: {len(result)} items: {result}")
                if result:
                    logger.info(f"Follow-up questions generated: {result}")
                    return result[:count]

            logger.warning(f"LLM follow-up parse failed returning empty suggestions. Raw output (first 100 chars): {resp_text[:100]}")
            return []

        except Exception as exc:
            if _is_ollama_unavailable(exc):
                cooldown_sec = max(0, int(getattr(settings, "OLLAMA_FOLLOWUP_RETRY_COOLDOWN_SEC", 120)))
                self._followup_llm_retry_after_ts = time.time() + cooldown_sec
                logger.info(
                    f"_generate_followup_questions: LLM unavailable; returning empty suggestions for "
                    f"{cooldown_sec}s: {exc}"
                )
                return []
            logger.warning(f"_generate_followup_questions failed: {exc}")
            return []

    def _score_candidate_question(self, candidate_question: str) -> tuple:
        """Run a candidate follow-up/clarifying question through actual
        retrieval and return (confidence, detected_language). Used so a
        suggested question is only shown if copying and re-asking it verbatim
        would itself retrieve confidently — otherwise it just leads the user
        to another dead end."""
        if not self.agentic_rag:
            return 0.0, "en"
        try:
            detected = self.document_loader.detect_languages(candidate_question)
            lang = "km" if detected in ("km", "multi") else "en"
            filters = (
                {"language": ["km", "multi"]} if lang == "km" else {"language": ["en", "multi"]}
            )
            chunks = self.agentic_rag.retriever.retrieve(
                question=candidate_question,
                filters=filters,
                collection_name=None,
                doc_id=None,
            )
            if not chunks:
                return 0.0, lang
            return self.agentic_rag.tools.confidence_score(candidate_question, chunks), lang
        except Exception as exc:
            logger.warning(f"Failed to verify candidate question confidence: {exc}")
            return 0.0, "en"

    def _generate_verified_followup_questions(
        self, question: str, top_answers: list, count: int, language: str
    ) -> list:
        """Generate follow-up questions and keep only the ones that
        themselves score a confident (>= threshold) retrieval match. Users
        routinely copy a suggested question and ask it next, so a suggestion
        that can't be confidently answered on its own is worse than not
        suggesting it — it's fine to come back with fewer than ``count``,
        even zero.
        """
        from ..config import CONFIDENCE_THRESHOLD_EN, CONFIDENCE_THRESHOLD_KM

        if count <= 0:
            return []

        verified: list = []
        seen: set = set()
        max_attempts = 4
        for attempt in range(max_attempts):
            still_needed = count - len(verified)
            if still_needed <= 0:
                break
            # Ask for a few extra candidates as buffer since not all will verify.
            candidates = self._generate_followup_questions(
                question, top_answers, still_needed + 3, language
            )
            if not candidates:
                # This round's LLM call returned nothing usable (empty/
                # malformed output, transient failure) — try again rather
                # than abandoning the remaining attempt budget over one bad
                # generation.
                continue
            for candidate in candidates:
                if len(verified) >= count or candidate in seen:
                    continue
                seen.add(candidate)
                score, cand_lang = self._score_candidate_question(candidate)
                cand_threshold = CONFIDENCE_THRESHOLD_KM if cand_lang == "km" else CONFIDENCE_THRESHOLD_EN
                if score >= cand_threshold:
                    verified.append(candidate)
                else:
                    logger.debug(
                        f"Discarding unverified follow-up question (confidence {score:.4f} "
                        f"< {cand_threshold:.4f}): {candidate}"
                    )

        if len(verified) < count:
            logger.info(
                f"Only {len(verified)}/{count} follow-up question(s) verified as high-confidence"
            )
        return verified

    def _synthesize_low_confidence_message(self, question: str, chunk: dict, language: str) -> str:
        """Generate a short, friendly, hedged message from the top chunk when
        confidence is between the reject floor and the answer threshold —
        acknowledges the uncertainty and points at what was found, without
        committing to a full answer."""
        try:
            km = language == "km"
            lang_name = "Khmer" if km else "English"
            header = (chunk.get("header") or "").strip()
            text = (chunk.get("text") or "").strip()
            snippet = " ".join(text.split()[:300])
            context = f"[{header}]\n{snippet}" if header else snippet

            prompt = (
                f"You are a friendly assistant. The user asked: \"{question}\"\n\n"
                f"The closest matching document section is below, but it may not fully "
                f"answer what they meant:\n{context}\n\n"
                f"Write a short, warm, conversational message (2-3 sentences) in {lang_name} "
                f"telling the user you're not fully sure this covers exactly what they asked, "
                f"briefly mention what this section is about, and invite them to confirm or "
                f"clarify. Do NOT directly answer the question. Return ONLY the message text, "
                f"no extra commentary, no quotes."
            )
            return self._llm_answer(prompt).strip()
        except Exception as exc:
            logger.warning(f"_synthesize_low_confidence_message failed: {exc}")
            return ""

    def _check_query_correction(self, user_input: str) -> Optional[str]:
        """
        Detect messy/garbled spelling in the user's query that would hurt retrieval.

        Unlike LLM intent routing (removed — proved unreliable), this does NOT decide
        conversation vs. document and does NOT silently auto-correct the query. It only
        flags input that's too messy to search on and asks the user to fix it themselves.

        Returns a friendly message (in the user's language) asking them to correct their
        input, or None if the query is clear enough to search directly.
        """
        try:
            # Section-header queries (e.g. pasted document titles) are always clear enough.
            if is_header_like_query(user_input):
                return None

            from ..text_utils import extract_json_object

            prompt = f"""You are DocBot, a helpful AI assistant for AMK Bank's internal document Q&A system.

Check whether the user's message below is too messy to understand — garbled words, heavy typos, or spelling so broken the intended question is unclear. Minor typos that don't obscure meaning are fine.

Respond with ONLY valid JSON:
{{"needs_correction": true | false, "message": "<text>"}}

- If too messy/unclear: set "needs_correction" to true, and write a short, friendly "message" in the EXACT SAME language as the user's message, asking them to please check and correct their spelling before asking again.
- If clear enough to understand: set "needs_correction" to false and "message" to "".

User message: "{user_input}"

JSON:"""

            msg = self.llm.invoke([HumanMessage(content=prompt)])
            data = extract_json_object((msg.content or "").strip())

            if not bool(data.get("needs_correction")):
                return None

            message = str(data.get("message", "") or "").strip()
            if not message:
                return None

            logger.info(f"Query flagged as too messy to search, asking user to correct: '{user_input}'")
            return message

        except Exception as e:
            if _is_ollama_unavailable(e):
                logger.warning(f"Ollama unavailable during query validation (fail-open): {e}")
            else:
                logger.error(f"Error validating query spelling: {e}")
            # Fail open — proceed straight to retrieval
            return None

    def reuse_history(self, question: str, question_embedded, language_name, session_id: str = None):
        # If we don't have embeddings available, skip history reuse gracefully
        if question_embedded is None:
            logger.info("No question embedding available - skipping history reuse.")
            return []

        # Get all history points
        scroll_filter = None
        if session_id:
            scroll_filter = models.Filter(
                must=[
                    models.FieldCondition(
                        key="session_id",
                        match=models.MatchValue(value=session_id)
                    )
                ]
            )
        scroll_result = self.client.scroll(
            collection_name=self.history_collection_name,
            scroll_filter=scroll_filter,
            limit=100
        )
        points = scroll_result[0]

        if not points:
            logger.info("No similar questions found in history.[1]")
            return []

        try:
            # Create similar_questions as LangChain documents
            similar_questions = []
            embeddings = []
            for point in points:
                payload = point.payload
                doc = LangChainDocument(
                    page_content=payload.get("question", ""),
                    metadata=payload
                )
                doc.id = point.id  # Add id attribute
                similar_questions.append(doc)
                embeddings.append(point.vector)

            embeddings_tensor = np.array(embeddings, dtype=np.float32)
            question_tensor = np.array(question_embedded, dtype=np.float32)

            if embeddings_tensor.ndim != 2 or embeddings_tensor.shape[1] != question_tensor.shape[1]:
                logger.warning(f"Vector dimension mismatch in history: question={question_tensor.shape}, stored={embeddings_tensor.shape}")
                return []

            # Using cosine similarity for history matching
            cos_sin_score = util.cos_sim(question_tensor, embeddings_tensor)
            cos_scores = cos_sin_score[0].cpu().numpy() if hasattr(cos_sin_score[0], 'cpu') else cos_sin_score[0].numpy()
            mask = cos_scores > 0.40
            related_questions = np.array(similar_questions)[mask]
            feedback_docs = self.user_feedback_compute(related_questions)

            compute_relation = util.semantic_search(
                question_tensor, embeddings_tensor, top_k=3, score_function=util.cos_sim
            )

            questions = []
            compute_relation_90 = []
            # Track complete answer data from history for restoration on page refresh
            history_answer_data = None

            first_history_candidate = None
            per_answer_history_candidate = None
            for item in compute_relation[0]:
                if item['score'] > 0.40:
                    answer_str = similar_questions[item['corpus_id']].metadata.get("answer", "")
                    answer_data = parse_history_json(answer_str, "reuse_history")
                    if answer_data is None:
                        continue # Skip this malformed entry

                    # Handle both new format (with answers array) and old format (string/dict without answers array)
                    if isinstance(answer_data, dict) and "answers" in answer_data:
                        answer_list = answer_data["answers"]
                    else:
                        # Migrate old format: convert string/single answer to answers array
                        try:
                            if isinstance(answer_data, str):
                                # Old format: plain text answer
                                answer_list = [{"text": answer_data, "doc_id": "", "file_name": ""}]
                                answer_data = {"answers": answer_list}
                                logger.info("? Migrated old string format to answers array")
                            elif isinstance(answer_data, dict) and "text" in answer_data:
                                # Old format: dict with text field instead of answers
                                answer_list = [answer_data]
                                answer_data = {"answers": answer_list}
                                logger.info("? Migrated old dict format to answers array")
                            else:
                                logger.warning(f"Unknown history format, skipping: {answer_str}")
                                continue
                        except Exception as e:
                            logger.warning(f"Failed to migrate old history format: {e}")
                            continue
                    
                    if answer_list and len(answer_list) > 0 and feedback_docs.get(answer_list[0].get("doc_id"), True):
                        compute_relation_90.append(item)
                        questions.append(similar_questions[item['corpus_id']].page_content)
                        logger.info(similar_questions[item['corpus_id']].page_content)

                        # Remember the first valid history candidate (fallback)
                        if not first_history_candidate:
                            first_history_candidate = answer_data
                            logger.info(f"? Candidate history found with {len(answer_data.get('document_references', []))} document references")

                        # Prefer history entries that contain per-answer document_reference(s)
                        has_per_answer_ref = False
                        try:
                            for ans in answer_list:
                                if isinstance(ans, dict) and ("document_reference" in ans or "document_references" in ans):
                                    has_per_answer_ref = True
                                    break
                        except Exception:
                            has_per_answer_ref = False

                        if has_per_answer_ref:
                            per_answer_history_candidate = answer_data
                            logger.info("? Found history entry containing per-answer document_reference; preferring this one")
                            break

            # Prefer per-answer history if found, otherwise fall back to first valid candidate
            if per_answer_history_candidate:
                history_answer_data = per_answer_history_candidate
                doc_refs_count = len(history_answer_data.get('document_references', [])) if isinstance(history_answer_data, dict) else 0
                logger.info(f"? Restored complete per-answer history data from history with {doc_refs_count} document references")
            elif first_history_candidate and not history_answer_data:
                history_answer_data = first_history_candidate
                doc_refs_count = len(history_answer_data.get('document_references', [])) if isinstance(history_answer_data, dict) else 0
                logger.info(f"? Restored complete answer data from history with {doc_refs_count} document references")

            # Return complete answer data with document_references for page refresh restoration
            if history_answer_data:
                # Ensure language is included (set it if missing)
                if "language" not in history_answer_data:
                    history_answer_data["language"] = language_name
                return history_answer_data
            return []

        except Exception as e:
            logger.error(f"Error in reuse_history: {e}")
            return []

    def safe_historical_handling(self, question: str, answer: str, question_id: str, session_id: str = None) -> bool:
        """ Safely handle historical data with proper error handling"""
        try:
            doc_ids = []
            try:
                answer_json = json.loads(answer)
                if isinstance(answer_json, dict) and "answers" in answer_json:
                    answer_lst = answer_json["answers"]
                    doc_ids = [ans.get('doc_id') for ans in answer_lst if ans.get('doc_id')]
                else:
                    doc_ids = [] # Handle cases where it's a string but not the expected JSON format
            except Exception as e:
                logger.error(f"Error parsing answer for doc_ids in safe_historical_handling: {str(e)}")
                doc_ids = []

            # Convert list to comma-separated string
            doc_ids_str = ','.join(doc_ids) if doc_ids else ""

            # Embed the question
            embedding = self.vector_service.embedding.embed_query(question)

            payload = {
                "id": str(question_id),
                "question": question,
                "answer": str(answer),  # Keep as string representation
                "timestamp": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime()),
                "related_doc": doc_ids_str,
                "session_id": str(session_id) if session_id else None,
                # Preserve any document_references present in the answer JSON or provided separately
                "document_references": (json.loads(answer).get("document_references") if isinstance(answer, str) and answer.strip().startswith("{") else None)
            }

            point = models.PointStruct(
                id=str(question_id),
                vector=embedding,
                payload=payload
            )

            # Add to the history collection
            self.client.upsert(collection_name=self.history_collection_name, points=[point])
            logger.info(f"Successfully added to history: question_id={question_id}, session_id={session_id}")
            return True

        except Exception as e:
            logger.error(f"Error in historical_handling: {e}")
            return False

    def user_feedback_compute(self, most_related_questions):
        doc_dict = {}
        for item in most_related_questions:
            metadata = item.metadata
            ans_str = metadata["answer"]
            ans_json = parse_history_json(ans_str, "user_feedback_compute")
            if ans_json is None:
                continue # Skip this malformed entry

            if isinstance(ans_json, dict) and "answers" in ans_json and ans_json["answers"]:
                ans = ans_json["answers"][0]
                if ans["doc_id"] not in doc_dict:
                    doc_dict[ans["doc_id"]] = {
                        "1":0,
                        "0":0,
                        "-1":0
                    }
            else:
                logger.warning(f"Unexpected answer format in history metadata for feedback: {ans_str}")
                continue
            is_relevant = ans.get("is_relevant", 0)  # Default to 0 (neutral) if key doesn't exist
            doc_dict[ans["doc_id"]][str(is_relevant)] += 1
        result = {}
        for doc_id, counts in doc_dict.items():
            if (counts["1"] + counts["-1"]>5) and (counts["1"] < counts["-1"]):
                result[doc_id] = False
            else:
                result[doc_id] = True
        return result

    def _get_no_info_response(self, question_id: str, language_name: str, simplified_output: bool, message: str = None):
        no_info_message = message if message else (
            "រកមិនឃើញព័ត៌មានពាក់ព័ន្ធទេ។ សូមសាកល្បងសួរជាភាសាអង់គ្លេសជំនួសវិញ ឬ សួរសំណួរទាក់ទងនឹងនីតិវិធីនិងគោលការណ៍របស់ AMK តែប៉ុណ្ណោះ។" if language_name == "Khmer" else "No relevant information found. Please try to ask in the Khmer language instead Or ask a question related to AMK SOPs and Policies only."
        )
        if simplified_output:
            return [no_info_message]
        return {
            "answers": [{
                "question_id": question_id,
                "text": no_info_message,
                "file_name": "",
                "doc_id": "",
                "id": 0,
                "is_relevant": 0
            }],
            "language": language_name,
            "document_references": [],
            "suggestions": [],
        }

    def _get_smalltalk_response(self, user_input: str, language_name: str) -> Optional[str]:
        """
        Return a canned friendly answer for greetings / identity / thanks / farewell
        messages (e.g. "hello", "hi", "who are you", "thank you", "bye"). Returns None
        for anything else so the normal retrieval flow continues.
        """
        q = user_input.strip().lower()
        tokens = [t.strip("?!.,;:'\"()") for t in q.split()]

        greeting_words = (
            "hello", "hi", "hey", "howdy", "yo", "greetings",
            "សួស្តី", "ជំរាបសួរ", "អាល់ឡូ", "អរុណសួស្តី", "ទិវាសួស្តី", "សាយ័ណ្ហសួស្តី",
        )
        greeting_phrases = (
            "good morning", "good afternoon", "good evening", "hi there", "hello there",
        )
        identity_phrases = (
            "who are you", "who r u", "who are u", "what are you", "what r u",
            "your name", "what's your name", "what is your name", "are you a robot",
            "are you human", "are you ai",
            "អ្នកជាអ្នកណា", "តើអ្នកជានរណា", "អ្នកជាអ្វី", "តើអ្នកជាអ្វី",
            "ឈ្មោះអ្នកអ្វី", "អ្នកឈ្មោះអ្វី", "តើអ្នកឈ្មោះអ្វី", "អ្នកជាមនុស្សមែនទេ",
        )
        thanks_words = ("thanks", "thank", "thx", "ty", "អរគុណ",)
        thanks_phrases = (
            "thank you", "thank u", "thanks a lot", "thanks so much", "much appreciated",
            "សូមអរគុណ", "អរគុណច្រើន", "អរគុណណាស់", "អរគុណច្រើនណាស់",
        )
        farewell_words = ("bye", "goodbye", "លាហើយ",)
        farewell_phrases = (
            "good bye", "see you", "see ya", "take care", "talk later", "talk to you later",
            "សូមលា", "ជួបគ្នាថ្ងៃក្រោយ", "ជួបគ្នាលើកក្រោយ",
        )

        if any(w in greeting_words for w in tokens) or any(p in q for p in greeting_phrases):
            return (
                "សួស្តី! តើខ្ញុំអាចជួយអ្នកអ្វីបានខ្លះនៅថ្ងៃនេះ?"
                if language_name == "Khmer" else
                "Hello! How can I help you today?"
            )
        if any(p in q for p in identity_phrases):
            return (
                "ខ្ញុំគឺ DocBot ជាជំនួយការ AI ដែលបង្កើតដោយធនាគារ AMK។ "
                "ខ្ញុំអាចជួយអ្នកឆ្លើយសំណួរ និងស្វែងរកព័ត៌មានអំពីគោលការណ៍ នីតិវិធី និងឯកសាររបស់ AMK។"
                if language_name == "Khmer" else
                "I'm DocBot, an AI assistant created by AMK Bank. "
                "I can help you with question answering and searching for information about AMK policies, procedures, and documents."
            )
        if any(w in thanks_words for w in tokens) or any(p in q for p in thanks_phrases):
            return (
                "សូមអញ្ជើញ! ខ្ញុំរីករាយដែលបានជួយ។ មានអ្វីផ្សេងទៀតដែលខ្ញុំអាចជួយអ្នកបានទេ?"
                if language_name == "Khmer" else
                "You're welcome! Happy to help. Is there anything else I can help you with?"
            )
        if any(w in farewell_words for w in tokens) or any(p in q for p in farewell_phrases):
            return (
                "លាហើយ! សូមមានថ្ងៃល្អ។"
                if language_name == "Khmer" else
                "Goodbye! Have a great day."
            )
        return None

    def _get_user_display_score_threshold(self, detected_language: str, use_agentic_retrieval: bool) -> float:
        return 0.0

    @staticmethod
    def _extract_display_score(item: dict) -> float:
        if not isinstance(item, dict):
            return 0.0

        raw_score = item.get("score")
        if raw_score in (None, ""):
            raw_score = item.get("max_score")
        if raw_score in (None, "") and isinstance(item.get("document_reference"), dict):
            raw_score = item["document_reference"].get("max_score")

        try:
            return float(raw_score or 0.0)
        except (TypeError, ValueError):
            return 0.0

    def _filter_user_visible_results(
        self,
        answers: List[dict],
        document_references: List[dict],
        detected_language: str,
        use_agentic_retrieval: bool,
    ) -> tuple[List[dict], List[dict], float]:
        score_threshold = self._get_user_display_score_threshold(
            detected_language,
            use_agentic_retrieval,
        )

        filtered_answers = [
            answer for answer in answers
            if self._extract_display_score(answer) >= score_threshold
        ]
        visible_doc_ids = {
            answer.get("doc_id")
            for answer in filtered_answers
            if isinstance(answer, dict) and answer.get("doc_id")
        }
        filtered_document_references = [
            ref for ref in document_references
            if self._extract_display_score(ref) >= score_threshold
            and (not visible_doc_ids or ref.get("doc_id") in visible_doc_ids)
        ]

        logger.info(
            f"Applied user-visible score threshold {score_threshold:.2f} "
            f"for language={detected_language} agentic={use_agentic_retrieval}: "
            f"answers {len(answers)}->{len(filtered_answers)}, "
            f"document_references {len(document_references)}->{len(filtered_document_references)}"
        )

        return filtered_answers, filtered_document_references, score_threshold

    def _convert_markdown_table_to_html(self, text: str) -> str:
        """Convert markdown pipe tables to HTML tables. More robust conversion."""
        try:
            lines = text.splitlines()
            result_lines = []
            i = 0
            
            while i < len(lines):
                line = lines[i]
                
                # Check if this line looks like a table row (contains |)
                if '|' in line and line.strip():
                    # Gather all consecutive table lines
                    table_lines = []
                    while i < len(lines) and '|' in lines[i]:
                        table_lines.append(lines[i])
                        i += 1
                    
                    # Check if this is actually a table (at least 1 line with |)
                    if len(table_lines) >= 1:
                        # Find the separator line (contains mostly - and | and :)
                        separator_idx = -1
                        for idx, tl in enumerate(table_lines):
                            stripped = tl.strip().replace('|', '').replace(' ', '').replace('-', '').replace(':', '')
                            if not stripped and ('-' in tl or ':' in tl):
                                separator_idx = idx
                                break
                        
                        rows = []
                        header_cells = []
                        
                        if separator_idx >= 0:
                            # Standard markdown table with separator
                            # If separator is at index 0, it means missing header
                            if separator_idx == 0:
                                body_lines = table_lines[separator_idx + 1:]
                                # Try to infer column count from the first body row
                                if body_lines:
                                    first_row_cells = [c.strip() for c in body_lines[0].strip().strip('|').split('|')]
                                    header_cells = [""] * len(first_row_cells) # Empty headers
                            else:
                                header_line = table_lines[0]
                                body_lines = table_lines[separator_idx + 1:]
                                header_cells = [c.strip() for c in header_line.strip().strip('|').split('|')]
                            
                            # Parse body
                            for bl in body_lines:
                                cells = [c.strip() for c in bl.strip().strip('|').split('|')]
                                if cells and any(c for c in cells):  # Skip empty rows
                                    rows.append(cells)
                                    
                        else:
                            # No separator - might be a simple pipe-delimited table
                            # Treat first row as header if it looks like one, or just body?
                            # For safety, treat as body with empty header if ambiguous
                            # But existing logic treated first row as header. Let's keep that but handle single row.
                            
                            # If only one line, it's ambiguous. But let's assume it's a row.
                            header_cells = [c.strip() for c in table_lines[0].strip().strip('|').split('|')]
                            body_lines = table_lines[1:]
                            
                            for bl in body_lines:
                                cells = [c.strip() for c in bl.strip().strip('|').split('|')]
                                if cells and any(c for c in cells):
                                    rows.append(cells)

                        # Build HTML table with inline styles
                        html = '<div style="overflow-x: auto;"><table style="width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 0.875rem;">\n'
                        
                        # Only render thead if we have non-empty headers
                        if header_cells and any(h for h in header_cells):
                            html += '<thead style="background-color: var(--primary); color: white;"><tr>\n'
                            for h in header_cells:
                                html += f'<th style="border: 1px solid #dee2e6; padding: 0.75rem 1rem; text-align: left; font-weight: 600;">{h}</th>\n'
                            html += '</tr></thead>\n'
                            
                        html += '<tbody>\n'
                        for row in rows:
                            html += '<tr>\n'
                            for cell in row:
                                html += f'<td style="border: 1px solid #dee2e6; padding: 0.75rem 1rem; background: white; color: #1a1a1a; font-weight: 500;">{cell}</td>\n'
                            html += '</tr>\n'
                        
                        html += '</tbody>\n</table></div>'
                        result_lines.append(html)

                    else:
                        # Not enough lines for a table, keep original
                        result_lines.extend(table_lines)
                else:
                    result_lines.append(line)
                    i += 1
            
            return '\n'.join(result_lines)
        except Exception as e:
            logger.error(f"Error converting markdown table to HTML: {e}")
            return text

    def llm_content(self, chunk_data: dict, question: str, language_name: str) -> str:
        """
        Called only when the top-1 retrieved chunk has header == 'Content'.

        The payload stores two fields:
          - 'content'      : clean body text (no markdown header prefix)
          - 'page_content' : "# Content  <title>\n<body>" (markitdown format)

        Flow:
          1. Use 'content' directly if present; otherwise strip the leading
             "# Content " line from 'page_content'.
          2. Send body + question to LLM with a strict grounded-answer prompt.
          3. Return the LLM answer, or the body text as fallback.
          4. Convert markdown tables to HTML if present.

        Chunks whose header != 'Content' never reach this function � response()
        returns them as "**header**\n\nbody" directly (old method).
        """
        try:
            # Use the clean 'content' field first (no "# Content" prefix).
            # Fall back to 'page_content' and strip the header line manually.
            body = (chunk_data.get('content') or '').strip()

            if not body:
                raw = (chunk_data.get('page_content') or '').strip()
                if not raw:
                    logger.warning("llm_content: chunk has no text, returning empty")
                    return ''
                # Strip the first markdown header line injected by markitdown
                # e.g, "# Content\nbody"?  "body"
                lines = raw.splitlines()
                body_lines = []
                header_removed = False
                for line in lines:
                    if not header_removed and re.match(r'^#{1,6}\s', line.strip()):
                        header_removed = True
                        continue
                    body_lines.append(line)
                body = '\n'.join(body_lines).strip() or raw

            logger.info(f"llm_content: body_length={len(body)}, question='{question[:80]}'")

            prompt = (
                "You are an expert Q&A assistant. "
                "Your task is to answer the user's question based *strictly* on the provided context.\n\n"
                "**Instructions:**\n"
                "1.  **Locate the relevant section**: Scan the context and identify ONLY the part "
                "that directly answers the question. The context may contain many sections "
                "do NOT return everything, only the matching section.\n"
                "2.  **Return that section verbatim**: Once you have identified the relevant "
                "section, copy it EXACTLY as it appears including all list items, table rows, "
                "and formatting. Do NOT summarise, shorten, paraphrase, or reformat it.\n"
                "3.  **Use ONLY the provided context**: If the answer is not in the context, "
                "respond with \"I am sorry, but the answer to your question is not available "
                "in the provided context.\"\n"
                "4.  **Do not use prior knowledge**: Your response must be grounded entirely in "
                "the text provided.\n"
                "5.  **No padding**: Do not add introductions, conclusions, or any text that is "
                "not part of the extracted answer itself.\n\n"
                f"**Context:**\n{body}\n\n"
                f"**User Question:**\n{question}\n\n"
                "**Answer:**"
            )

            from ..config import LLM_CONTENT_ENABLED
            if not LLM_CONTENT_ENABLED:
                logger.info("llm_content: disabled via config, returning raw body")
                result = body.strip()
                return result if result else ""

            logger.info("llm_content: invoking LLM")
            result = self._llm_answer(prompt).strip()

            if result:
                logger.info(f"llm_content: got answer, length={len(result)}")
                
                # Convert markdown tables to HTML if present
                if '|' in result:
                    lines = result.splitlines()
                    # Check if this looks like a markdown table (has separator row in first 3 lines)
                    is_table = False
                    for i in range(min(3, len(lines))):
                        line = lines[i].strip()
                        # specific regex for separator line: only contains |, -, :, and spaces
                        if line and re.match(r'^[\s|:-]+$', line) and '-' in line:
                            is_table = True
                            break
                    
                    if is_table:
                        logger.info("llm_content: markdown table detected, converting to HTML")
                        try:
                            converted = self._convert_markdown_table_to_html(result)
                            logger.info(f"llm_content: table conversion successful, result length={len(converted)}")
                            return converted
                        except Exception as e:
                            logger.warning(f"llm_content: table conversion failed: {e}, returning original markdown")
                            return result
                
                return result

            logger.warning("llm_content: LLM returned empty, falling back to body text")
            return body

        except Exception as e:
            if _is_ollama_unavailable(e):
                logger.warning(f"Ollama unavailable in llm_content (using fallback): {e}")
            else:
                logger.error(f"llm_content error: {e}")
            return (chunk_data.get('content') or chunk_data.get('page_content', '')).strip()

    def _llm_answer(self, prompt: str) -> str:
        """Invoke the main LLM, streaming generated tokens to the active
        stream channel (Redis) so the web process can relay them as SSE.

        Falls back to a plain ``invoke`` when no stream is active, token
        streaming is disabled, or streaming fails.
        """
        from base.services.stream_bus import get_current_stream_id, publish_token

        stream_id = get_current_stream_id()
        if stream_id:
            try:
                from ..config import STREAM_TOKENS_ENABLED

                if STREAM_TOKENS_ENABLED:
                    parts = []
                    buf = ""
                    for chunk in self.llm.stream([HumanMessage(content=prompt)]):
                        piece = chunk.content or ""
                        if not piece:
                            continue
                        parts.append(piece)
                        buf += piece
                        if len(buf) >= 4 or buf.endswith((" ", "\n")):
                            publish_token(stream_id, buf)
                            buf = ""
                    if buf:
                        publish_token(stream_id, buf)
                    return "".join(parts)
            except Exception as exc:
                logger.warning(
                    f"Token streaming failed ({exc}); falling back to full generation"
                )
        msg = self.llm.invoke([HumanMessage(content=prompt)])
        return msg.content or ""

    def _synthesize_answer(self, question: str, chunks: List[Dict], language: str, is_content_header: bool = False) -> str:
        """Synthesize an answer from multiple chunks with citations."""
        try:
            _answer_prefix_instruction = (
                "If the question is specific and factual (asking for a particular value, date, name, requirement, etc.), "
                "you MUST begin your answer with exactly one direct-answer line in this format: "
                "**Answer:** <the specific value/date/name/requirement that answers the question>. "
                "Then stop. Do NOT add any extra text, explanation, or supporting details after the **Answer:** line.\n\n"
            )

            SYNTHESIS_PROMPT = f"""You are a helpful assistant.
Extract the answer from the context below based on the question.
If the answer is not in the context, use the context to answer as best you can.
Do NOT say "not found" if the context contains the information.
CRITICAL: Answer in the EXACT SAME language as the context below. If the context is in English, answer in English. If the context is in Khmer, answer in Khmer. NEVER translate the context content.
{_answer_prefix_instruction}Context:
{{context}}

Question:
{{question}}

Answer:"""

            context_parts = []
            for i, chunk in enumerate(chunks):
                ref = chunk.get("reference", {})
                # Format: [section]
                # User requested removal of document title and page number from context headers
                section = chunk.get('header', 'Content')
                
                header_line = f"[{section}]"
                content = chunk.get("text", "")
                context_parts.append(f"{header_line}\n{content}")
                
            context_str = "\n\n".join(context_parts)
            
            prompt = SYNTHESIS_PROMPT.format(
                context=context_str,
                question=question,
            )
            logger.info(
                f"_synthesize_answer: invoking LLM with {len(chunks)} chunks"
                + (" (content-header request)" if is_content_header else "")
            )

            result = self._llm_answer(prompt).strip()

            # Check for markdown table and convert to HTML if needed (matching legacy behavior)
            if '|' in result:
                lines = result.splitlines()
                # Check if this looks like a markdown table (has separator row in first 3 lines)
                is_table = False
                for i in range(min(3, len(lines))):
                    line = lines[i].strip()
                    # specific regex for separator line: only contains |, -, :, and spaces
                    if line and re.match(r'^[\s|:-]+$', line) and '-' in line:
                        is_table = True
                        break
                
                if is_table:
                    logger.info("_synthesize_answer: markdown table detected, converting to HTML")
                    try:
                        # Attempt to use the helper method if available in this class context
                        if hasattr(self, '_convert_markdown_table_to_html'):
                            converted = self._convert_markdown_table_to_html(result)
                            logger.info(f"_synthesize_answer: table conversion successful, result length={len(converted)}")
                            return converted
                    except Exception as e:
                        logger.warning(f"_synthesize_answer: table conversion failed: {e}, returning original markdown")
                        return result
            
            return result
            
        except Exception as e:
            logger.error(f"_synthesize_answer failed: {e}")
            # Fallback to first chunk content
            if chunks:
                return chunks[0].get("text", "")
            return ""

    def response(self, question, question_id=None, file_type=None, user_token=None, simplified_output: bool = False, session_id=None, answer_style: str = "exact", doc_id: str = None):
        if not question_id:
            question_id = str(uuid.uuid4())
        logger.info(f"Starting response generation for question_id: {question_id}")

        original_question = question
        question = strip_mention_prefix(question)
        if original_question != question:
            logger.info(f"Sanitized mentioned question for retrieval: '{original_question[:120]}' -> '{question[:120]}'")

        # Track start time for performance evaluation
        start_time = time.time()

        # Check memory status at the beginning
        memory_status = MemoryManager.get_memory_status()
        logger.info(f"Memory status at start: {memory_status}")

        # Force cleanup if critical memory level
        if memory_status['needs_critical_cleanup']:
            logger.warning("CRITICAL: Memory usage too high, forcing cleanup before processing")
            MemoryManager.force_cleanup()
            MemoryManager.force_gpu_cleanup()

        # Validate input query
        if not question or not isinstance(question, str) or not question.strip():
            logger.warning(f"Invalid query: empty or None")
            self.token_logger.finish_query_session(
                self.token_logger.start_query_session(query_id=question_id, question=question)
            )
            return self._get_no_info_response(question_id, "English", simplified_output)

        # Validate query is not gibberish - check if it can be detected as a valid language
        try:
            detected_lang = self.document_loader.detect_languages(question.strip())
            if detected_lang not in ['km', 'en', 'multi']:
                logger.warning(f"Query detected as unsupported language: {detected_lang}. Query: {question}")
                self.token_logger.finish_query_session(
                    self.token_logger.start_query_session(query_id=question_id, question=question)
                )
                return self._get_no_info_response(question_id, "English", simplified_output)
            
            # Additional validation for Khmer: detect gibberish using zero-width character pattern
            # Gibberish Khmer often has unusual zero-width character usage (U+200B, U+200C, etc.)
            if detected_lang == 'km':
                zero_width_count = sum(1 for c in question if ord(c) in [0x200B, 0x200C, 0x200D, 0xFEFF])
                # Extract only Khmer characters for word-like analysis
                khmer_only = ''.join(c for c in question if '\u1780' <= c <= '\u17FF')
                
                # If zero-width chars are excessive OR text is too short after cleaning
                if zero_width_count > 2 or (len(khmer_only) < 3 and len(question) > 5):
                    logger.warning(f"Khmer query detected as gibberish: {question}")
                    self.token_logger.finish_query_session(
                        self.token_logger.start_query_session(query_id=question_id, question=question)
                    )
                    return self._get_no_info_response(question_id, "Khmer", simplified_output)
        except Exception as e:
            logger.error(f"Error validating query language: {e}")
            # Continue processing on error

        query_session_id = self.token_logger.start_query_session(
            query_id=question_id,
            question=question,
        )

        # Ensure cleanup happens even if an exception occurs
        try:
            # Step 1: Query spelling validation (ask user to fix messy input before searching)
            from ..config import QUERY_VALIDATION_ENABLED, RETRIEVAL_K

            # Fast path: obvious greetings / identity — no LLM call at all
            try:
                smalltalk_lang = "Khmer" if self.document_loader.detect_languages(question) in ('km', 'multi') else "English"
            except Exception:
                smalltalk_lang = "English"
            smalltalk_message = self._get_smalltalk_response(question, smalltalk_lang)
            if smalltalk_message:
                logger.info(f"Small talk detected, answering directly (no retrieval): '{question[:60]}'")
                self.token_logger.finish_query_session(
                    self.token_logger.start_query_session(query_id=question_id, question=question)
                )
                return self._get_no_info_response(
                    question_id, smalltalk_lang, simplified_output, message=smalltalk_message
                )

            # Everything past the greeting fast path goes straight to vector DB search.
            # QUERY_VALIDATION_ENABLED only gates whether we ask the user to fix messy
            # spelling first — it no longer runs LLM intent routing (removed: unreliable).
            if QUERY_VALIDATION_ENABLED:
                logger.info("Step 1: Checking query spelling...")
                correction_message = self._check_query_correction(question)
                if correction_message:
                    logger.info("Query too messy to search — asking user to correct input")
                    self.token_logger.finish_query_session(
                        self.token_logger.start_query_session(query_id=question_id, question=question)
                    )
                    try:
                        detected_lang = self.document_loader.detect_languages(question)
                        response_lang = "Khmer" if detected_lang in ('km', 'multi') else "English"
                    except:
                        response_lang = "English"
                    return self._get_no_info_response(
                        question_id, response_lang, simplified_output, message=correction_message
                    )
            retrieval_query = question
            
            # Validate that query refinement produced meaningful output
            if not retrieval_query or not retrieval_query.strip() or len(retrieval_query.strip()) < 2:
                logger.warning(f"Query refinement returned empty/invalid result. Original: {question}, Refined: {retrieval_query}")
                self.token_logger.finish_query_session(
                    self.token_logger.start_query_session(query_id=question_id, question=question)
                )
                # Detect language of original query for appropriate response
                try:
                    detected_lang = self.document_loader.detect_languages(question)
                    response_lang = "Khmer" if detected_lang in ('km', 'multi') else "English"
                except:
                    response_lang = "English"
                return self._get_no_info_response(question_id, response_lang, simplified_output)

            k = RETRIEVAL_K

            try:
                detected_language = self.document_loader.detect_languages(retrieval_query)
                if detected_language == 'km':
                    language_name = "Khmer"
                    query_language = 'km'
                elif detected_language == 'multi':
                    language_name = "Khmer"
                    query_language = None
                else:
                    language_name = "English"
                    query_language = 'en'
                logger.info(f"Detected language: {language_name} ({detected_language}), normalized query_language: {query_language} for question: {question}")
            except Exception as e:
                logger.error(f"Error detecting language: {e}")
                detected_language = 'en'
                language_name = "English"
                query_language = 'en'

            try:
                _t = {'start': time.time()}
                logger.info(f"Detected_language: {language_name}, {detected_language}")
                question_embedded = None
                if self.vector_service and getattr(self.vector_service, 'embedding', None):
                    try:
                        question_embedded = self.vector_service.embedding.embed_query(retrieval_query)
                        _t['embed'] = time.time()
                    except Exception as e:
                        logger.warning(f"Failed to embed query: {e}")
                        question_embedded = None
                else:
                    logger.warning("Embedding service not available - skipping embedding/reuse_history.")

                # Memory cleanup after embedding
                if MemoryManager.should_cleanup():
                    MemoryManager.force_cleanup()
                    logger.info(f"Memory cleanup performed after embedding. Status: {MemoryManager.get_memory_status()}")

                # Enable history reuse to restore PDF references on page refresh
                check_history = self.reuse_history(retrieval_query, question_embedded, language_name, session_id)
                if check_history:
                    logger.info(f"? History reused successfully with {len(check_history.get('document_references', []))} document references")
                    # Return complete history with document_references preserved
                    return check_history

                logger.info("Continue processing...")
                retrieval_collection = None if doc_id else file_type
                use_agentic_retrieval = bool(self.agentic_rag)
                if use_agentic_retrieval:
                    logger.info("[AgenticRAG] Using agentic multi-step retrieval")
                    related_docs = self.agentic_rag.get_docs(
                        question=retrieval_query,
                        collection_name=retrieval_collection,
                        query_language=query_language,
                        doc_id=doc_id,
                        language=detected_language,
                    )
                else:
                    logger.warning("[AgenticRAG] Not available — no fallback to classic retrieval")
                    related_docs = {}
                logger.info(f"Related documents found: {len(related_docs) if related_docs else 0}")
                _t['retrieval'] = time.time()


                # Check memory after document retrieval
                memory_status = MemoryManager.get_memory_status()
                logger.info(f"Memory status after document retrieval: {memory_status}")
                
                if memory_status['needs_cleanup']:
                    logger.info("Performing memory cleanup after document retrieval")
                    MemoryManager.force_cleanup()
                    MemoryManager.force_gpu_cleanup()

                if not related_docs:
                    logger.warning("No related documents found")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # NOTE: There is no legacy score-threshold filtering here by design.
                # When AgenticRAG is active it already applies its own confidence
                # gate using RRF scores internally; the rerank (_rerank_score)
                # values it returns are cross-encoder scores (typically
                # 0.001-0.05) and must NOT be compared against similarity-based
                # thresholds (0.50-0.65).
                relevant_doc_ids = list(related_docs.keys())
                
                # Filter out inactive documents
                from document.models import Document as DocModel
                # Convert UUIDs to strings for consistent comparison
                active_doc_ids = set(
                    str(doc_id) for doc_id in DocModel.objects.filter(
                        id__in=relevant_doc_ids,
                        is_active=True
                    ).values_list('id', flat=True)
                )
                
                # Remove inactive documents from related_docs
                inactive_count = len(relevant_doc_ids) - len(active_doc_ids)
                if inactive_count > 0:
                    inactive_doc_ids = set(relevant_doc_ids) - active_doc_ids
                    logger.info(f"Filtering out {inactive_count} inactive/deleted documents from search results")
                    logger.info(f"Inactive document IDs: {list(inactive_doc_ids)}")
                    
                    # Log detailed status of each document
                    for doc_id in relevant_doc_ids:
                        try:
                            doc = DocModel.objects.get(id=doc_id)
                            logger.debug(f"Document {doc_id}: is_active={doc.is_active}, status={getattr(doc, 'status', 'N/A')}, name={getattr(doc, 'name', 'N/A')}")
                        except DocModel.DoesNotExist:
                            logger.debug(f"Document {doc_id}: NOT FOUND in database")
                    
                    related_docs = {doc_id: doc_data for doc_id, doc_data in related_docs.items() if doc_id in active_doc_ids}
                    relevant_doc_ids = list(related_docs.keys())
                
                if not relevant_doc_ids:
                    logger.info("No active documents found in search results.")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Collect all chunks organized by document with their references
                all_sections = []  # Store each doc's chunks + reference together

                # STEP-BY-STEP RANKING: Sort documents by relevance score (max_score)
                # This ensures top PDFs are shown first, followed by other related items
                sorted_doc_ids = sorted(
                    relevant_doc_ids,
                    key=lambda doc_id: float(related_docs[doc_id].get('max_score', 0.0)),
                    reverse=True
                )
                
                # Show all documents ranked by relevance (top 3 first, then others)
                logger.info(f"Processing {len(sorted_doc_ids)} documents in ranked order: {[(d, related_docs[d].get('max_score')) for d in sorted_doc_ids]}")

                for doc_id in sorted_doc_ids:
                    try:
                        file_name = related_docs[doc_id].get("file_name") or "Untitled Document"
                        if file_name == "Document":
                            file_name = "PDF Document"

                        # Process each chunk individually
                        chunks_for_doc = related_docs[doc_id]["chunks"]
                        
                        for chunk_idx, chunk in enumerate(chunks_for_doc):
                            # Use page_content for full content (fallback to content if not available)
                            chunk_content = chunk.get("page_content") or chunk.get("content", "")
                            
                            logger.info(f"DEBUG: chunk_idx={chunk_idx}, content length={len(chunk_content)}, has page_content={'page_content' in chunk}")

                            # Debug: Check if content has newlines
                            if chunk_idx == 0 and '|' in chunk_content:
                                logger.info(f"DEBUG: First chunk in doc {doc_id} has {chunk_content.count(chr(10))} newlines")
                                logger.info(f"DEBUG: First chunk content preview (first 500 chars): {repr(chunk_content[:500])}")

                            # Skip empty chunks
                            if not chunk_content or len(chunk_content.strip()) < 20:
                                logger.info(f"Chunk {chunk_idx} in document {doc_id} has insufficient content, skipping")
                                continue

                            # Each chunk gets its own reference - store as structured data
                            page_num = chunk.get("page", 1)
                            chunk_count = len(chunks_for_doc)
                            max_score = related_docs[doc_id].get("max_score", 0.0)
                            
                            # Format chunk as HTML table row data for storage
                            # Table will be assembled in the answers array
                            chunk_score = float(chunk.get("score", max_score))
                            table_row_data = {
                                "content": chunk_content,
                                "document": file_name,
                                "page": page_num,
                                "score": f"{chunk_score:.2f}",
                                "doc_id": doc_id
                            }
                            
                            # Store chunk with structured reference data for frontend
                            chunk_header = chunk.get("header", "")
                            chunk_data = {
                                "text": chunk_content,  # Plain text for table
                                "table_row": table_row_data,  # Table row data
                                "header": chunk_header,  # Section header for LLM processing
                                "header_level": chunk.get("header_level", 1),
                                "chunk_index": chunk.get("chunk_index", 0),
                                "content_type": chunk.get("content_type", "text"),
                                "image_alt_text": chunk.get("image_alt_text", ""),
                                "images": normalize_image_urls(chunk.get("images", [])),
                                "reference": {
                                    "file_name": file_name,
                                    "doc_id": doc_id,
                                    "file_url": f"/v/{doc_id}",
                                    "page": page_num,
                                    "chunks_count": chunk_count,
                                    "max_score": f"{max_score:.2f}",
                                    "score": chunk_score,
                                    "has_table": chunk.get("has_table", False),
                                    "images": normalize_image_urls(chunk.get("images", [])),
                                },
                                "score": chunk_score,
                                "has_table": chunk.get("has_table", False)
                            }
                            
                            all_sections.append(chunk_data)
                            logger.info(f"? Added chunk {chunk_idx} from doc_id: {doc_id}, page: {page_num}")

                    except Exception as e:
                        logger.error(f"Error processing document {doc_id}: {e}")
                        continue

                # Check if we have any sections before creating response
                if not all_sections:
                    logger.warning("No valid chunk content generated")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Sort by chunk-level relevance score (descending) and keep top 5
                all_sections_sorted = sorted(all_sections, key=lambda x: float(x.get("score", 0)), reverse=True)
                all_sections_top5 = all_sections_sorted[:4]  # Keep top 5 chunks

                if not all_sections_top5:
                    logger.warning("No chunks found after sorting")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Group chunks by doc_id to get all content from each document
                doc_chunks_map = {}
                for sec in all_sections_top5:
                    doc_id = sec.get("reference", {}).get("doc_id")
                    if doc_id not in doc_chunks_map:
                        doc_chunks_map[doc_id] = []
                    doc_chunks_map[doc_id].append(sec)

                # Get top document's chunks (all of them)
                top_doc_id = all_sections_top5[0].get("reference", {}).get("doc_id")
                all_top_chunks = doc_chunks_map.get(top_doc_id, [])
                logger.info(f"Using all {len(all_top_chunks)} chunks from top doc: {top_doc_id}")

                extracted_section = ""
                follow_up_chunks = []
                answer_chunks = []
                is_low_confidence = False

                if self.agentic_rag:
                    from ..config import CONFIDENCE_THRESHOLD_EN, CONFIDENCE_THRESHOLD_KM, FOLLOWUP_SUGGESTIONS_COUNT

                    # Agentic synthesis: Use top chunks from ALL documents (multi-hop support)
                    context_chunks = all_sections_top5
                    answer_chunks = context_chunks[:1]

                    # Check first chunk header to decide strategy
                    top_chunk = context_chunks[0] if context_chunks else {}
                    top_header = (top_chunk.get("header") or "").strip()

                    # AgenticRAG bakes its confidence-gate score into every chunk's
                    # "score" field (see AgenticRAG._to_combined_docs). Anything
                    # below CONFIDENCE_REJECT_FLOOR is already rejected before
                    # generative.py ever sees it, so a chunk arriving here with a
                    # score below the confident-answer threshold is specifically
                    # the "floor <= score < threshold" middle band: not confident
                    # enough to commit to an answer, so use ONLY chunk 1 (the same
                    # chunk the answer came from) to ask the user a clarifying
                    # follow-up question. At/above threshold, use chunk 2 alone
                    # (not a broad multi-doc pool) as the source for the full set
                    # of follow-up questions — one solid chunk gives the LLM
                    # enough material to generate all of them.
                    top_confidence = float(top_chunk.get("score", 0.0))
                    confidence_threshold = (
                        CONFIDENCE_THRESHOLD_KM if detected_language == "km" else CONFIDENCE_THRESHOLD_EN
                    )
                    is_low_confidence = top_confidence < confidence_threshold

                    logger.info(
                        f"[AgenticRAG] Synthesizing answer from {len(context_chunks)} chunks "
                        f"(confidence={top_confidence:.4f}, threshold={confidence_threshold:.4f}, "
                        f"low_confidence={is_low_confidence})"
                    )

                    if is_low_confidence:
                        # Not confident enough to commit to a full answer. The
                        # LLM reads chunk 1 and tells the user back, in a warm/
                        # friendly way, that it isn't fully sure — that message
                        # is always shown (no separate source excerpt below it).
                        # Any suggested follow-up question shown alongside it
                        # must independently clear the confident-answer
                        # threshold (>0.75) itself, so copying and re-asking it
                        # actually works — if none clear that bar, the friendly
                        # message alone is still a complete, non-empty response.
                        follow_up_chunks = []
                        friendly_message = self._synthesize_low_confidence_message(
                            question, top_chunk, detected_language
                        )
                        suggested_candidate = [{
                            "header": top_chunk.get("header", ""),
                            "text": top_chunk.get("text", ""),
                        }]
                        suggested_questions = self._generate_verified_followup_questions(
                            question, suggested_candidate, FOLLOWUP_SUGGESTIONS_COUNT, detected_language
                        )
                        parts = [friendly_message] if friendly_message else []
                        if suggested_questions:
                            parts.append("\n".join(f"- {q}" for q in suggested_questions))
                        extracted_section = "\n\n".join(parts)
                    else:
                        # Source from chunks 2-4 (not just chunk 2 alone) — a
                        # single chunk often doesn't contain enough distinct
                        # sub-topics to reliably yield COUNT independently
                        # verifiable (>=threshold) questions, which was
                        # producing inconsistent counts (0-3) run to run.
                        follow_up_chunks = context_chunks[1:4]

                        # User request: "keep my old logic if user ask not realted with llm_content just header join with content"
                        # Meaning: If header != "Content", just return verbatim text (header + content)
                        if top_header == "Content":
                            # Strictly filter chunks to only those with header "Content"
                            content_chunks = [c for c in context_chunks if (c.get("header") or "").strip() == "Content"]
                            logger.info(f"[AgenticRAG] Filtered {len(context_chunks)} chunks to {len(content_chunks)} 'Content' chunks")
                            if content_chunks:
                                answer_chunks = content_chunks[:1]

                            # 1. Synthesize (LLM extraction/generation) using filtered chunks
                            # Use a specific prompt for Content/Table of Contents extraction to match legacy behavior
                            # We pass a flag to _synthesize_answer to use the permissive prompt
                            raw_answer = self._synthesize_answer(question, content_chunks[:1], language_name, is_content_header=True)

                            # 2. Verify
                            # Skip verification for Content/TOC requests as they are structural/lists and often fail strict fact-checking
                            # or just return the raw answer if verification is disabled/fails
                            extracted_section = raw_answer
                        else:
                            # Synthesize answer with LLM from top 1 chunk
                            logger.info(f"[AgenticRAG] Synthesizing answer for header '{top_header}'")
                            extracted_section = self._synthesize_answer(question, context_chunks[:1], language_name, is_content_header=False)

                        # Append top source chunk below the answer as reference (skip for Content headers)
                        if top_header != "Content":
                            reference_parts = []
                            for chunk in context_chunks[:1]:
                                rendered_chunk = format_answer_chunk(chunk)
                                if rendered_chunk:
                                    reference_parts.append(rendered_chunk)
                            reference_text = "\n\n".join(reference_parts) if reference_parts else ""
                            if reference_text:
                                extracted_section = f"{extracted_section}\n\n---\n\n{reference_text}"

                else:
                    # Legacy: Restrict to single top document
                    # Split: top 1 chunk for answer, remaining 4 for follow-up questions
                    answer_chunks = all_top_chunks[:1]  # default: 1 chunk for answer

                    # If user asks with a pasted header/title (short header-like query),
                    # and top chunk is header-only, include extra chunks from same doc.
                    if is_header_like_query(question) and answer_chunks:
                        top_chunk = answer_chunks[0]
                        top_header = (top_chunk.get("header") or "").strip()
                        top_text = (top_chunk.get("text") or "").strip()

                        top_body = re.sub(r'^#+\s*' + re.escape(top_header) + r'\s*\n*', '', top_text, count=1) if top_header else top_text
                        if top_header and top_body.lstrip().startswith(top_header):
                            top_body = top_body.lstrip()[len(top_header):].lstrip('\n').lstrip()

                        # Header is present but body is too thin -> pull a couple more chunks.
                        if top_header and len(top_body.strip()) < 40:
                            extra_chunks = []
                            for c in all_top_chunks[1:]:
                                c_text = (c.get("text") or "").strip()
                                if len(c_text) >= 40:
                                    extra_chunks.append(c)
                                if len(extra_chunks) >= 2:
                                    break
                            if extra_chunks:
                                answer_chunks = [top_chunk] + extra_chunks
                                logger.info(
                                    f"Header-like query detected; expanded answer chunks "
                                    f"from 1 to {len(answer_chunks)}"
                                )

                    follow_up_chunks = [c for c in all_top_chunks if c not in answer_chunks][:4]

                    # Build answer from the top chunk
                    combined_content_parts = []
                    for chunk in answer_chunks:
                        chunk_text = chunk.get("text", "")
                        chunk_header = (chunk.get("header") or "").strip()
                        logger.info(f"response: processing chunk header='{chunk_header}'")

                        if chunk_header == "Content" and question:
                            logger.info(f"response: invoking llm_content for question='{question[:100]}'")
                            llm_processed_text = self.llm_content(
                                chunk_data={
                                    "content": chunk_text,
                                    "page_content": chunk_text,
                                    "header": chunk_header
                                },
                                question=question,
                                language_name=language_name
                            )
                            if llm_processed_text:
                                _no_answer_phrases = [
                                    "not available", "i am sorry", "cannot find",
                                    "not found", "not in the provided context", "does not contain",
                                ]
                                _is_no_answer = any(
                                    p in llm_processed_text.lower() for p in _no_answer_phrases
                                )
                                if not _is_no_answer:
                                    chunk_text = llm_processed_text
                                    logger.info(f"response: llm_content returned {len(chunk_text)} chars")
                                else:
                                    logger.info(
                                        "response: llm_content returned 'not available' - "
                                        "keeping raw chunk text as fallback"
                                    )

                        rendered_chunk = format_answer_chunk(chunk, chunk_text)
                        if rendered_chunk:
                            combined_content_parts.append(rendered_chunk)

                    # Join content
                    extracted_section = "\n\n---\n\n".join(combined_content_parts)
                    logger.info(f"Combined {len(combined_content_parts)} chunks into answer, {len(follow_up_chunks)} chunks for follow-ups")

                # Create answer with combined content
                answers = []
                ref = all_sections_top5[0]["reference"]
                doc_id = ref["doc_id"]
                page = ref.get("page", 1)
                score = self._extract_display_score(ref) or ref.get("max_score", 0.5)
                answer_images = normalize_image_urls([
                    image
                    for chunk in answer_chunks
                    for image in chunk.get("images", [])
                ])
                extracted_section = ensure_image_markdown(extracted_section, answer_images)

                if extracted_section and extracted_section.strip():
                    table_html = f"<tr data-doc='{doc_id}' data-pages='{page}'><td>{ref['file_name']}</td><td>{page}</td><td>{extracted_section}</td></tr>"
                    answers.append({
                        "question_id": question_id,
                        "text": extracted_section,
                        "file_name": ref["file_name"],
                        "doc_id": doc_id,
                        "page": page,
                        "pages": [page],
                        "score": score,
                        "images": answer_images,
                        "id": 0,
                        "is_relevant": 0,
                        "document_reference": {
                            "doc_id": doc_id,
                            "file_name": ref["file_name"],
                            "file_url": f"/v/{doc_id}",
                            "page": page,
                            "pages": [page],
                            "max_score": score,
                            "images": answer_images,
                        },
                        "html_table_row": table_html
                    })
                    logger.info(f"? Created answer with extracted section ({len(extracted_section)} chars)")
                else:
                    logger.warning("No relevant section extracted from top chunk")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Track unique document for document_references
                unique_docs = {
                    doc_id: {
                        "doc_id": doc_id,
                        "file_name": ref["file_name"],
                        "pages": {page},
                        "scores": [score],
                        "images": set(answer_images),
                    }
                }

                # Candidate pool for follow-up questions.
                if follow_up_chunks:
                    all_sections = follow_up_chunks
                else:
                    all_sections = [
                        s for s in all_sections_top5
                        if s.get("reference", {}).get("doc_id") != top_doc_id
                           or s not in answer_chunks
                    ]
                    logger.info(
                        f"follow_up_chunks empty using {len(all_sections)} sections "
                        f"from all_sections_top5 as followup pool"
                    )

                logger.info(f"Created 1 answer from extracted section ({len(extracted_section)} chars)")
                
                # Check if we have any answers with relevant information
                if not answers or len(answers) == 0:
                    logger.warning("No relevant information found in any chunks after LLM filtering")
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Build document_references array as clickable PDF cards
                # Only include documents that actually have answers (not filtered out)
                document_references = []
                docs_with_answers = set(answer["doc_id"] for answer in answers)
                _t['process'] = time.time()

                from ..config import FOLLOWUP_SUGGESTIONS_ENABLED, FOLLOWUP_SUGGESTIONS_COUNT
                suggestions_early = []

                for doc_id in sorted_doc_ids:  # Use same sort order as chunks
                    if doc_id in unique_docs and doc_id in docs_with_answers:
                        doc_info = unique_docs[doc_id]
                        pages_list = sorted(list(doc_info["pages"]))
                        max_score = max(doc_info["scores"]) if doc_info["scores"] else 0.5
                        chunks_count = len([a for a in answers if a["doc_id"] == doc_id])

                        if len(pages_list) == 1:
                            page_display_str = f"page {pages_list[0]}"
                        elif pages_list:
                            page_display_str = f"pages {', '.join(map(str, pages_list))}"
                        else:
                            page_display_str = "N/A"
                        pdf_card_html = f'''<div class="flex flex-col p-4 rounded-xl border border-gray-200 bg-white hover:bg-primary/5 hover:border-primary/30 transition-all duration-200 cursor-pointer group/doc" onclick="window.location='/v/{doc_id}'">
<div class="flex items-start gap-3 w-full">
<div class="p-2 bg-primary/10 rounded-lg flex-shrink-0 group-hover/doc:bg-primary/20 transition-all">
<img alt="PDF" loading="lazy" width="24" height="24" decoding="async" data-nimg="1" class="w-5 h-5" src="/PDFicon.svg" style="color: transparent;">
</div>
<div class="flex-1 min-w-0">
<p class="text-sm font-semibold text-gray-900 truncate group-hover/doc:text-primary transition-colors">{doc_info["file_name"]}</p>
<p class="text-xs text-gray-500 mt-1"><span class="font-semibold text-primary">{page_display_str} </span>{chunks_count} chunks Score: {max_score:.2f}</p>
</div>
<div class="text-primary opacity-0 group-hover/doc:opacity-100 transition-opacity text-lg">?</div>
</div>
</div>'''

                        document_references.append({
                            "doc_id": doc_id,
                            "file_name": doc_info["file_name"],
                            "file_url": f"/v/{doc_id}",
                            "chunks_count": chunks_count,
                            "max_score": max_score,
                            "pages": pages_list,
                            "page_display": page_display_str,
                            "images": sorted(list(doc_info.get("images", set()))),
                            "html_card": pdf_card_html
                        })

                logger.info(f"Generated {len(answers)} answers from {len(document_references)} documents (filtered from {len(sorted_doc_ids)} total retrieved)")
                logger.info(f"Documents with relevant answers: {[ref['file_name'] for ref in document_references]}")

                answers, document_references, display_score_threshold = self._filter_user_visible_results(
                    answers=answers,
                    document_references=document_references,
                    detected_language=detected_language,
                    use_agentic_retrieval=use_agentic_retrieval,
                )
                if not answers:
                    logger.warning(
                        f"No answers remain after applying user-visible score threshold "
                        f"{display_score_threshold:.2f} for language={detected_language}"
                    )
                    self.token_logger.finish_query_session(query_session_id)
                    return self._get_no_info_response(question_id, language_name, simplified_output)

                # Check memory after document processing
                memory_status = MemoryManager.get_memory_status()
                logger.info(f"Memory status after document processing: {memory_status}")
                
                if memory_status['needs_cleanup']:
                    logger.info("Performing final memory cleanup after document processing")
                    MemoryManager.force_cleanup()
                    MemoryManager.force_gpu_cleanup()

                completed_session = self.token_logger.finish_query_session(query_session_id)

                if answers:
                    # Skip LLM processing - chunks already have inline references
                    # Save to history with session_id if provided
                    # Remove html_card from document_references before saving (keep only data fields)
                    clean_document_references = [
                        {k: v for k, v in ref.items() if k != "html_card"}
                        for ref in document_references
                    ]
                    
                    # Preserve per-answer references as top-level to ensure refresh matches streaming display
                    per_answer_references = []
                    for ans in answers:
                        dr = None
                        if isinstance(ans, dict):
                            if 'document_reference' in ans and isinstance(ans.get('document_reference'), dict):
                                dr = ans.get('document_reference')
                            elif 'document_references' in ans and isinstance(ans.get('document_references'), list) and ans.get('document_references'):
                                first_dr = ans.get('document_references')[0]
                                if isinstance(first_dr, dict):
                                    dr = first_dr
                        if dr:
                            per_answer_references.append({k: v for k, v in dr.items() if k != "html_card"})
                        else:
                            # Fallback: construct minimal ref from common fields
                            doc_id = ans.get('doc_id') if isinstance(ans, dict) else None
                            file_name = ans.get('file_name') if isinstance(ans, dict) else None
                            page = ans.get('page') if isinstance(ans, dict) else None
                            score = self._extract_display_score(ans) or ans.get('max_score', 0.5)
                            if doc_id or file_name:
                                per_answer_references.append({
                                    'doc_id': doc_id,
                                    'file_name': file_name or '',
                                    'file_url': ans.get('file_url') if isinstance(ans, dict) and ans.get('file_url') else (f"/v/{doc_id}" if doc_id else None),
                                    'page': page,
                                    'max_score': score
                                })

                    # Prepare history and response selection (limit answers & generate followups)
                    try:
                        # Logic: Always show 1 answer (top chunk). In the low-confidence
                        # middle band, ask a single clarifying follow-up from that same
                        # chunk; at/above the confident-answer threshold, generate the
                        # full set of follow-ups from chunk 2 alone.
                        top_n = 1  # Always show 1 answer
                        suggestions_count = 1 if is_low_confidence else FOLLOWUP_SUGGESTIONS_COUNT

                        selected_answers = answers[:top_n]
                        selected_per_answer_references = per_answer_references[:top_n] if per_answer_references else []

                        # Aggregate only the selected documents for the top answers
                        sel_doc_ids = set(a.get('doc_id') for a in selected_answers if isinstance(a, dict) and a.get('doc_id'))
                        selected_clean_document_references = [ref for ref in clean_document_references if ref.get('doc_id') in sel_doc_ids] if clean_document_references else []

                        # Build chunk-level follow-up candidates from the top relevant chunks (prefer chunks NOT in selected answers)
                        chunk_candidates = []
                        try:
                            top_chunks = all_sections if isinstance(all_sections, list) else []
                            # If still empty, pull from the full all_sections_top5 pool
                            if not top_chunks and isinstance(all_sections_top5, list):
                                top_chunks = all_sections_top5
                            for chunk in top_chunks:
                                try:
                                    ref = chunk.get('reference') if isinstance(chunk, dict) else None
                                    doc_id = ref.get('doc_id') if ref else None
                                    # prefer chunks from other docs first
                                    if doc_id and doc_id in sel_doc_ids:
                                        continue
                                    chunk_candidates.append({
                                        'header': chunk.get('header', ''),
                                        'file_name': ref.get('file_name') if ref else '',
                                        'page': ref.get('page') if ref else None,
                                        'pages': [ref.get('page')] if ref and ref.get('page') else [],
                                        'text': chunk.get('text') if isinstance(chunk, dict) else str(chunk)
                                    })
                                except Exception as e:
                                    logger.warning(f"Error processing chunk for followup candidates: {e}")
                            # If not enough candidates, include chunks from selected docs to fill
                            if len(chunk_candidates) < suggestions_count:
                                for chunk in top_chunks:
                                    try:
                                        ref = chunk.get('reference') if isinstance(chunk, dict) else None
                                        candidate = {
                                            'header': chunk.get('header', ''),
                                            'file_name': ref.get('file_name') if ref else '',
                                            'page': ref.get('page') if ref else None,
                                            'pages': [ref.get('page')] if ref and ref.get('page') else [],
                                            'text': chunk.get('text') if isinstance(chunk, dict) else str(chunk)
                                        }
                                        if candidate not in chunk_candidates:
                                            chunk_candidates.append(candidate)
                                    except Exception:
                                        pass
                                    if len(chunk_candidates) >= suggestions_count:
                                        break
                        except Exception as e:
                            logger.warning(f"Error building chunk_candidates for followups: {e}")
                            chunk_candidates = []

                        # Generate follow-up suggestions using LLM. Skipped in the
                        # low-confidence band: the "answer" text there already IS
                        # a single clarifying question, so a separate suggestions
                        # list would be redundant.
                        suggestions = []
                        if is_low_confidence:
                            logger.info("Skipping separate follow-up suggestions — answer is already a clarifying question")
                        elif FOLLOWUP_SUGGESTIONS_ENABLED:
                            try:
                                suggestions = self._generate_verified_followup_questions(question, chunk_candidates[:3], suggestions_count, detected_language)
                                _t['followup_llm'] = time.time()
                                if suggestions:
                                    logger.info(f"Generated {len(suggestions)} follow-up suggestions")
                                else:
                                    logger.debug("Follow-up suggestion generation returned empty list")
                            except Exception as e:
                                logger.info(f"Follow-up generation failed: {e}")
                        else:
                            logger.info("Follow-up suggestions disabled via config")

                        # Build history payload using selected answers and suggestions
                        history_data = {
                            "answers": selected_answers,
                            "document_references": selected_per_answer_references,
                            "document_references_aggregated": selected_clean_document_references,
                            "suggestions": suggestions
                        }
                        if session_id:
                            history_data["session_id"] = str(session_id)

                        # Save history including suggestions
                        try:
                            history_data["language"] = language_name
                            success = self.safe_historical_handling(question, json.dumps(history_data), question_id, session_id)
                            if not success:
                                logger.warning("Failed to save to history")
                        except Exception as e:
                            logger.error(f"Error saving history: {e}")

                        # Build combined_answer with proper formatting (answers joined with separators)
                        combined_answer_parts = []
                        for i, ans in enumerate(selected_answers, start=1):
                            ans_text = ans.get("text", "") if isinstance(ans, dict) else str(ans)
                            if ans_text:
                                # Clean up bold colon patterns from table cells
                                ans_text = cleanup_bold_colon(ans_text)
                                combined_answer_parts.append(ans_text)
                                # Debug: Check newlines in answer text
                                logger.info(f"DEBUG: Answer {i} has {ans_text.count(chr(10))} newlines, length={len(ans_text)}")
                                if '|' in ans_text:
                                    logger.info(f"DEBUG: Answer {i} contains table pipes. First 300 chars: {repr(ans_text[:300])}")
                        combined_answer = "\n\n---\n\n".join(combined_answer_parts) if combined_answer_parts else ""
                        
                        # Debug: Check final combined_answer
                        logger.info(f"DEBUG: combined_answer has {combined_answer.count(chr(10))} newlines total")

                        # Log timing summary
                        _t['total'] = time.time()
                        embed_t = _t.get('embed', _t['start']) - _t['start']
                        retrieval_t = _t.get('retrieval', _t.get('embed', _t['start'])) - _t.get('embed', _t['start'])
                        process_t = _t.get('process', _t.get('retrieval', _t['start'])) - _t.get('retrieval', _t['start'])
                        followup_t = _t.get('followup_llm', _t.get('process', _t['start'])) - _t.get('process', _t['start'])
                        other_t = _t['total'] - _t['start'] - embed_t - retrieval_t - process_t - followup_t
                        logger.info(f"[TIMING] embed={embed_t:.2f}s | retrieval={retrieval_t:.2f}s | process={process_t:.2f}s | followup_llm={followup_t:.2f}s | other={other_t:.2f}s | total={_t['total']-_t['start']:.2f}s")

                        # Prepare final response payload
                        if simplified_output:
                            return {
                                "answers": [ans.get("text", "") for ans in selected_answers],
                                "combined_answer": combined_answer,
                                "language": language_name,
                                "suggestions": suggestions
                            }

                        return {
                            "answers": selected_answers,
                            "combined_answer": combined_answer,
                            "document_references": selected_clean_document_references,
                            "language": language_name,
                            "suggestions": suggestions
                        }
                    except Exception as e:
                        logger.error(f"Error preparing response selection: {e}")
                        # Fallback to original full payload in case of error
                        try:
                            history_data = {
                                "answers": answers,
                                "document_references": per_answer_references,
                                "document_references_aggregated": clean_document_references
                            }
                            if session_id:
                                history_data["session_id"] = str(session_id)
                            history_data["language"] = language_name
                            self.safe_historical_handling(question, json.dumps(history_data), question_id, session_id)
                        except Exception:
                            pass
                        # Build combined_answer for fallback
                        fallback_combined_parts = []
                        for i, ans in enumerate(answers, start=1):
                            ans_text = ans.get("text", "") if isinstance(ans, dict) else str(ans)
                            if ans_text:
                                # Clean up bold colon patterns from table cells
                                ans_text = cleanup_bold_colon(ans_text)
                                fallback_combined_parts.append(ans_text)
                        fallback_combined = "\n\n---\n\n".join(fallback_combined_parts) if fallback_combined_parts else ""
                        # Return the original full response as last resort
                        # NOTE: suggestions may not have been generated yet in this error path,
                        # so fallback to early-generated suggestions or empty list
                        fallback_suggestions = suggestions if 'suggestions' in locals() and isinstance(suggestions, list) else (suggestions_early if suggestions_early else [])
                        logger.info(f"Error fallback: using {len(fallback_suggestions)} suggestions (early={len(suggestions_early)}, main={len(suggestions) if 'suggestions' in locals() else 0})")
                        return {
                            "answers": answers,
                            "combined_answer": fallback_combined,
                            "document_references": clean_document_references,
                            "language": language_name,
                            "suggestions": fallback_suggestions
                        }
                else:
                    return self._get_no_info_response(question_id, language_name, simplified_output)
            except Exception as e:
                logger.error(f"Error in response method: {e}")
                self.token_logger.finish_query_session(query_session_id)
                return self._get_no_info_response(question_id, language_name, simplified_output)

        except Exception as e:
            logger.error(f"Error in response method: {e}")
            self.token_logger.finish_query_session(query_session_id)
            return self._get_no_info_response(question_id, language_name, simplified_output)

