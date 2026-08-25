"""Redis-backed mutex serializing GPU embedding work.

BGE-M3 embedding (and the reranker) run on a shared GPU. If several
DocumentIndexingJobs embed concurrently — e.g. the documents from a
multi-file batch upload all getting picked up by celery-rag's thread pool
at once — the concurrent GPU allocations can exhaust GPU memory. This lock
forces the actual embedding call to run one document at a time; jobs that
lose the race simply requeue themselves instead of blocking a worker
thread, so unrelated chat RAG queries on the same celery-rag worker are not
starved while a batch drains.
"""

from __future__ import annotations

from base.services.stream_bus import get_client

LOCK_NAME = "docbot:embedding-lock"
# Safety valve only, in case a worker dies mid-embedding and never releases
# the lock — not the expected embedding duration for one document.
LOCK_TIMEOUT_SECONDS = 1200


def acquire_embedding_lock():
    """Return an unacquired redis-py Lock; caller controls blocking/retry."""
    return get_client().lock(LOCK_NAME, timeout=LOCK_TIMEOUT_SECONDS)
