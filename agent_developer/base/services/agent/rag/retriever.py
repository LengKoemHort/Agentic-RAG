"""
Multi-pass Agentic Retriever.

Execution order
───────────────
Pass A  Broad hybrid search
        Query: original question
        top_k: TOP_K_BROAD (default 40)
        Purpose: cast a wide semantic net

Pass B  Rerank + prune
        All unique chunks from Pass A are re-scored with
        ``RAGTools.rerank()`` (RRF-norm + keyword overlap)
        Only the top TOP_K_RERANK (default 15) are returned

The output is a list of chunk dicts ready for the confidence gate and
downstream answer synthesis.
"""

from __future__ import annotations

import logging
from typing import Dict, List, Optional

from .tools import RAGTools

logger = logging.getLogger(__name__)


class AgenticRetriever:
    """
    Executes the multi-pass retrieval strategy.

    This class is stateless between calls — every call to :meth:`retrieve`
    is independent.
    """

    def __init__(self, tools: RAGTools) -> None:
        self.tools = tools

    # ── Public API ────────────────────────────────────────────────────────────

    def retrieve(
        self,
        question: str,
        filters: Dict[str, object],
        collection_name: Optional[str],
        doc_id: Optional[str] = None,
    ) -> List[dict]:
        """
        Execute the two-pass retrieval and return reranked chunks.

        Args:
            question:        Original user query.
            filters:         Qdrant filters (e.g. language hints).
            collection_name: Qdrant collection to search (None = all collections).
            doc_id:          When set, restricts retrieval to a single document
                             (used when the user is querying a specific file).

        Returns:
            Up to ``TOP_K_RERANK`` chunk dicts sorted by ``_rerank_score`` desc.
        """
        from .config import TOP_K_BROAD, TOP_K_RERANK

        # Merge doc_id restriction into filters so it is pushed into the Qdrant
        # query rather than applied as a lossy Python post-filter.
        filters = dict(filters)
        if doc_id:
            filters["source"] = str(doc_id)
            logger.info(f"[Retriever] doc_id mention active – restricting search to source={doc_id}")

        # ── Pass A: broad search ──────────────────────────────────────────
        logger.info(f"[Retriever] Pass A  top_k={TOP_K_BROAD}")
        all_chunks = self.tools.hybrid_search(
            query=question,
            top_k=TOP_K_BROAD,
            collection_name=collection_name,
            filters=filters,
        )
        logger.info(f"[Retriever] Pass A  → {len(all_chunks)} chunks")

        if not all_chunks:
            return []

        # ── Pass B: rerank + prune ────────────────────────────────────────
        logger.info(f"[Retriever] Pass B  rerank → keep top {TOP_K_RERANK}")
        reranked = self.tools.rerank(question, all_chunks)
        top_chunks = reranked[:TOP_K_RERANK]

        if top_chunks:
            logger.info(
                f"[Retriever] Final: {len(top_chunks)} chunks  "
                f"top_rerank={top_chunks[0].get('_rerank_score', 0):.4f}  "
                f"top_rrf={top_chunks[0].get('score', 0):.5f}"
            )
        else:
            logger.warning("[Retriever] Final: 0 chunks after reranking")

        return top_chunks
