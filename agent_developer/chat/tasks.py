import logging

from celery import shared_task
from django.conf import settings

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    max_retries=2,
    default_retry_delay=10,
    acks_late=True,
    reject_on_worker_lost=True,
    soft_time_limit=300,
    time_limit=360,
    queue='rag',
)
def process_rag_query(
    self,
    question: str,
    file_type=None,
    user_token=None,
    session_id=None,
    doc_id=None,
    stream_id=None,
):
    """Process a RAG query asynchronously via Celery worker.

    This runs the full RAG pipeline (embedding, retrieval, LLM synthesis)
    on a dedicated Celery worker, freeing the HTTP worker thread immediately.

    When ``stream_id`` is set, answer tokens are published to the Redis
    stream bus as the LLM generates them, and a ``complete``/``error`` event
    is published when the pipeline finishes.
    """
    from .utils import ask_question as _ask_question_sync
    from base.services.stream_bus import (
        clear_current_stream_id,
        publish_complete,
        publish_error,
        set_current_stream_id,
    )

    set_current_stream_id(stream_id)
    logger.info(
        f"[Celery:RAG] Processing question='{question[:80]}...' "
        f"session={session_id} doc_id={doc_id} stream_id={stream_id}"
    )
    try:
        result = _ask_question_sync(
            question=question,
            file_type=file_type,
            user_token=user_token,
            session_id=session_id,
            doc_id=doc_id,
            async_processing=False,
        )
        logger.info(f"[Celery:RAG] Completed question='{question[:80]}...'")
        if stream_id:
            publish_complete(stream_id, result if isinstance(result, dict) else {})
        return result
    except Exception as exc:
        logger.error(f"[Celery:RAG] Failed question='{question[:80]}...': {exc}")
        try:
            raise self.retry(exc=exc)
        except Exception:
            if stream_id:
                publish_error(stream_id, str(exc))
            return {"error": str(exc), "status": "failed"}
    finally:
        clear_current_stream_id()
