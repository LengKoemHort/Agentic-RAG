"""Redis-backed streaming bus that relays LLM tokens from the RAG worker
(celery-rag) to the web process, which forwards them to the browser over SSE.

Transport: Redis PUB/SUB on channel ``docbot:stream:<stream_id>``.

Message envelope::

    {"type": "token",    "text": "<chunk of generated text>"}
    {"type": "complete", "data": {<full response_data dict>}}
    {"type": "error",    "message": "<error text>"}

The worker publishes tokens as the answer is generated; when the full RAG
pipeline finishes it publishes ``complete`` (or ``error``). The web process
subscribes, relays tokens, and emits the final completion event.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time

import redis

logger = logging.getLogger(__name__)

CHANNEL_PREFIX = "docbot:stream:"


# ── thread-local stream context (worker side) ────────────────────────────
_ctx = threading.local()


def set_current_stream_id(stream_id: str | None) -> None:
    _ctx.stream_id = stream_id


def get_current_stream_id() -> str | None:
    return getattr(_ctx, "stream_id", None)


def clear_current_stream_id() -> None:
    _ctx.stream_id = None


def _channel(stream_id: str) -> str:
    return f"{CHANNEL_PREFIX}{stream_id}"


def channel_for(stream_id: str) -> str:
    """Public channel name for a stream id (used to pre-subscribe)."""
    return _channel(stream_id)


# ── redis client ─────────────────────────────────────────────────────────
_client = None


def get_client() -> "redis.Redis":
    """Lazy Redis client sharing the same broker the Celery worker uses."""
    global _client
    if _client is None:
        url = (
            os.environ.get("CELERY_BROKER_URL")
            or os.environ.get("REDIS_URL")
            or "redis://redis:6379/0"
        )
        _client = redis.Redis.from_url(url, decode_responses=True)
    return _client


def _safe_jsonable(value):
    """Recursively keep only JSON-safe primitives (drop blobs like html_card)."""
    if isinstance(value, dict):
        return {
            k: _safe_jsonable(v)
            for k, v in value.items()
            if k != "html_card"
        }
    if isinstance(value, list):
        return [_safe_jsonable(v) for v in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return None


def publish(channel: str, payload: dict) -> None:
    try:
        get_client().publish(
            channel,
            json.dumps(payload, ensure_ascii=False, default=str),
        )
    except Exception:
        logger.warning("stream_bus publish failed", exc_info=True)


def publish_token(stream_id: str, text: str) -> None:
    if not text:
        return
    publish(_channel(stream_id), {"type": "token", "text": text})


def publish_complete(stream_id: str, response_data) -> None:
    try:
        publish(_channel(stream_id), {"type": "complete", "data": _safe_jsonable(response_data)})
    except Exception:
        logger.warning("stream_bus publish_complete failed", exc_info=True)


def publish_error(stream_id: str, message: str) -> None:
    publish(_channel(stream_id), {"type": "error", "message": message})


def listen(stream_id: str, timeout: float = 300.0, pubsub=None):
    """Yield parsed channel messages until ``complete``/``error`` (exclusive).

    Raises TimeoutError when ``timeout`` seconds elapse without a terminal
    event (matches the old blocking celery result timeout). Pass a pre-created
    (already-subscribed) ``pubsub`` to avoid losing early messages.
    """
    if pubsub is None:
        pubsub = get_client().pubsub()
        pubsub.subscribe(_channel(stream_id))
    channel = _channel(stream_id)
    deadline = time.time() + timeout
    try:
        while True:
            remaining = deadline - time.time()
            if remaining <= 0:
                raise TimeoutError(f"stream '{stream_id}' timed out after {timeout}s")
            try:
                message = pubsub.get_message(timeout=min(remaining, 1.0))
            except Exception:
                raise TimeoutError(f"stream '{stream_id}' connection lost")
            if message is None or message.get("type") != "message":
                continue
            try:
                payload = json.loads(message.get("data") or "{}")
            except Exception:
                continue
            if not isinstance(payload, dict):
                continue
            yield payload
            if payload.get("type") in ("complete", "error"):
                return
    finally:
        try:
            pubsub.unsubscribe(channel)
            pubsub.close()
        except Exception:
            pass
