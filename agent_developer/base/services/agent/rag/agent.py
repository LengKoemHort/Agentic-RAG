"""
Agentic RAG Orchestrator.

Full pipeline
─────────────
1. Language gate    Detect query language; reject if not km / en / multi.
2. Multi-pass retrieve
                    Pass A  (broad, top_k=40)
                    Pass C  (rerank → top 15)
3. Retry            If retrieval is empty, retry with a broader (no-filter) search.
4. Confidence gate  Compute retrieval confidence; if below threshold, translate query
                    to the other language (km↔en), re-retrieve, re-check.
5. Convert          Translate ranked chunks into the dict format expected by
                    ResponseGenerationService.response().

Integration with generative.py
────────────────────────────────
ResponseGenerationService.__init__() creates an AgenticRAG instance and stores
it as self.agentic_rag.  The classic get_related_docs() path has been removed;
response() now calls:

    related_docs = self.agentic_rag.get_docs(...)

directly.  The return value is 100 % compatible with the existing downstream
processing (llm_content routing, follow-up question generation, history
saving, etc.).
"""

from __future__ import annotations

import logging
import time
from typing import Any, Dict, List, Optional
from langchain_core.messages import HumanMessage

from .config import (
    CONFIDENCE_REJECT_FLOOR,
    CONFIDENCE_THRESHOLD_EN,
    CONFIDENCE_THRESHOLD_KM,
    MAX_RETRIES,
    SUPPORTED_LANGUAGES,
)
from .retriever import AgenticRetriever
from .tools import RAGTools

logger = logging.getLogger(__name__)


class AgenticRAG:
    """
    Agentic RAG orchestrator that replaces single-pass retrieval with a
    multi-pass, confidence-gated pipeline.

    The public entry point is :meth:`get_docs`, which returns a dict in the
    format expected by ``ResponseGenerationService.response()``.
    """

    def __init__(self, vector_service, llm) -> None:
        """
        Args:
            vector_service: Initialized :class:`VectorStoreService`.
            llm:            Initialized LangChain ChatOllama (or compatible).
        """
        self.llm = llm
        self.tools = RAGTools(vector_service, llm)
        self.retriever = AgenticRetriever(self.tools)
        logger.info("[AgenticRAG] Initialized (tools + retriever)")

    # ── Public API ────────────────────────────────────────────────────────────

    def get_docs(
        self,
        question: str,
        collection_name: Optional[str],
        query_language: Optional[str],
        doc_id: Optional[str] = None,
        language: str = "en",
    ) -> Dict[str, Any]:
        """
        Run the full agentic pipeline and return a combined_chunks dict.

        Args:
            question:        User's query (already refined by response()).
            collection_name: Qdrant collection name (= file_type), or None.
            query_language:  Qdrant language filter ("km" | "en" | None).
            doc_id:          Restrict retrieval to a single document UUID.
            language:        Detected language code ("km" | "en" | "multi").

        Returns:
            A ``combined_chunks`` dict with the format expected by
            ``ResponseGenerationService.response()``, or ``{}`` when
            confidence is too low / language is unsupported / no results
            are found.

        Combined_chunks format::

            {
                "<doc_source_uuid>": {
                    "file_name":     str,
                    "combined_text": str,
                    "chunks":        [<chunk_dicts compatible with response()>],
                    "max_score":     float,
                }
            }
        """
        if doc_id and collection_name:
            logger.info(
                f"[AgenticRAG] doc-scoped retrieval for doc_id={doc_id}; ignoring collection hint '{collection_name}' and searching across collections"
            )
            collection_name = None

        logger.info(
            f"[AgenticRAG] get_docs: question='{question[:80]}' "
            f"lang={language} collection={collection_name} doc_id={doc_id}"
        )

        _start = time.perf_counter()
        # ── 1. Language gate ──────────────────────────────────────────────
        if language not in SUPPORTED_LANGUAGES:
            logger.warning(f"[AgenticRAG] Unsupported language '{language}' — rejecting")
            return {}

        # ── 2. Multi-pass retrieval with retry ────────────────────────────
        filters = self._language_filters(language)
        top_chunks = self._retrieve_with_retry(
            question=question,
            filters=filters,
            collection_name=collection_name,
            doc_id=doc_id,
        )

        threshold = CONFIDENCE_THRESHOLD_KM if language == "km" else CONFIDENCE_THRESHOLD_EN

        # Track the best-scoring attempt seen so far. If nothing ever clears
        # the confident-answer threshold but something clears the reject
        # floor, that best top-1 chunk is returned so the caller can ask the
        # user a clarifying follow-up instead of guessing further.
        best_chunks: List[dict] = []
        best_confidence = 0.0

        if not top_chunks:
            logger.warning("[AgenticRAG] No chunks after retrieval — will try translated query")
        else:
            confidence = self.tools.confidence_score(question, top_chunks)
            if confidence >= threshold:
                logger.info(f"[AgenticRAG] Confidence {confidence:.4f} >= {threshold:.4f} — proceeding")
                return self._to_combined_docs(top_chunks, confidence=confidence)
            logger.warning(f"[AgenticRAG] Confidence {confidence:.4f} < threshold {threshold:.4f}")
            best_chunks, best_confidence = top_chunks, confidence

        # Below threshold: translate the query to the other language and
        # retry retrieval before giving up.
        other_lang = "en" if language == "km" else "km"
        threshold = CONFIDENCE_THRESHOLD_KM if other_lang == "km" else CONFIDENCE_THRESHOLD_EN
        translated = self._translate(question, language, other_lang)
        if translated and translated != question:
            logger.info(f"[AgenticRAG] Translated query ({language}->{other_lang}): '{translated}'")
            filters2 = self._language_filters(other_lang)
            top_chunks2 = self._retrieve_with_retry(
                translated, filters2, collection_name, doc_id
            )
            if top_chunks2:
                confidence2 = self.tools.confidence_score(translated, top_chunks2)
                if confidence2 >= threshold:
                    logger.info(f"[AgenticRAG] Confidence after translate {confidence2:.4f} >= {threshold:.4f} — proceeding")
                    return self._to_combined_docs(top_chunks2, confidence=confidence2)
                logger.warning(f"[AgenticRAG] Confidence after translate {confidence2:.4f} < threshold {threshold:.4f}")
                if confidence2 > best_confidence:
                    best_chunks, best_confidence = top_chunks2, confidence2
            else:
                logger.warning("[AgenticRAG] No chunks after translation either")

        # Still below the confident-answer threshold after translation.
        #   - best_confidence >= CONFIDENCE_REJECT_FLOOR: not confident enough
        #     to answer outright, but not garbage either — return the top-1
        #     chunk only, so the caller can ask the user a clarifying
        #     follow-up question grounded in it.
        #   - best_confidence < CONFIDENCE_REJECT_FLOOR (or nothing found at
        #     all): reject automatically.
        if best_chunks and best_confidence >= CONFIDENCE_REJECT_FLOOR:
            logger.warning(
                f"[AgenticRAG] Confidence {best_confidence:.4f} is between the reject floor "
                f"{CONFIDENCE_REJECT_FLOOR:.4f} and the answer threshold — returning top-1 chunk "
                f"only for a clarifying follow-up."
            )
            return self._to_combined_docs(best_chunks[:1], confidence=best_confidence)

        logger.warning(
            f"[AgenticRAG] Confidence {best_confidence:.4f} below reject floor "
            f"{CONFIDENCE_REJECT_FLOOR:.4f} (or nothing retrieved) — rejecting automatically."
        )
        return {}

    # ── Private: retrieval with retry ─────────────────────────────────────────

    def _retrieve_with_retry(
        self,
        question: str,
        filters: Dict[str, object],
        collection_name: Optional[str] = None,
        doc_id: Optional[str] = None,
    ) -> List[dict]:
        """Multi-pass retrieval with retry loop."""
        for attempt in range(MAX_RETRIES + 1):
            chunks = self.retriever.retrieve(
                question=question,
                filters=filters,
                collection_name=collection_name,
                doc_id=doc_id,
            )
            if chunks:
                return chunks
            if attempt < MAX_RETRIES:
                logger.info(f"[AgenticRAG] Retry {attempt+1}/{MAX_RETRIES} with broader search")
                filters = {}
        return []

    # ── Private: helpers ──────────────────────────────────────────────────────

    @staticmethod
    def _language_filters(language: str) -> Dict[str, List[str]]:
        """Qdrant language filter for the detected language (km/en/multi)."""
        if language == "km":
            return {"language": ["km", "multi"]}
        if language == "en":
            return {"language": ["en", "multi"]}
        return {}   # "multi" or unknown → no language restriction

    # ── Private: query translation ────────────────────────────────────────────

    def _translate(self, text: str, src_lang: str, dst_lang: str) -> Optional[str]:
        lang_map = {"km": "Khmer", "en": "English"}
        prompt = (
            f"Translate the following {lang_map.get(src_lang, src_lang)} text "
            f"to {lang_map.get(dst_lang, dst_lang)}. "
            f"Return ONLY the translation, no explanations.\n\n{text}"
        )
        try:
            msg = self.llm.invoke([HumanMessage(content=prompt)])
            return (msg.content or "").strip()
        except Exception as e:
            logger.warning(f"[AgenticRAG] Translation failed: {e}")
            return None

    # ── Private: format conversion ────────────────────────────────────────────

    @staticmethod
    def _to_combined_docs(chunks: List[dict], confidence: Optional[float] = None) -> Dict[str, Any]:
        """Group chunks by source for ResponseGenerationService, normalizing field names."""
        grouped = {}
        for c in chunks:
            chunk_score = (
                confidence
                if confidence is not None
                else float(c["_rerank_score"] if c.get("_rerank_score") is not None else c.get("score", 0.0))
            )
            normalized = {
                "content": c.get("content") or c.get("page_content", ""),
                "page_content": c.get("page_content", ""),
                "page": int(c.get("page_number") or c.get("page", 1)),
                "header": c.get("header", ""),
                "header_level": int(c.get("header_level", 1)),
                "chunk_index": int(c.get("chunk_index", 0)),
                "has_table": bool(c.get("has_table", False)),
                "score": chunk_score,
                "file_name": c.get("file_name", "Document"),
                "source": c.get("source", "unknown"),
                "language": c.get("language", ""),
                "content_type": c.get("content_type", "text"),
            }
            src = normalized["source"]
            if src not in grouped:
                grouped[src] = {
                    "file_name": normalized["file_name"],
                    "max_score": 0.0,
                    "chunks": [],
                }
            grouped[src]["chunks"].append(normalized)
            grouped[src]["max_score"] = max(grouped[src]["max_score"], normalized["score"])
        logger.info(f"[AgenticRAG] Returning {len(grouped)} doc(s)")
        return grouped
