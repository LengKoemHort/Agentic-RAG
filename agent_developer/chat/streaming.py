import json
import logging
import uuid

from django.http import StreamingHttpResponse

from base.application.chat_queries import AnswerUserQueryHandler
from base.services.stream_bus import listen

logger = logging.getLogger(__name__)

STREAM_DELEGATE_TIMEOUT = 330


def _is_no_info_response(response_data: dict) -> bool:
    """Detect the canonical no-relevant-information response."""
    if not isinstance(response_data, dict):
        return False

    no_info_markers = (
        "no relevant information found",
        "រកមិនឃើញព័ត៌មានពាក់ព័ន្ធទេ",
        "[no_info]",
    )

    def _contains_no_info_marker(value: object) -> bool:
        text = str(value or "").strip().lower()
        if not text:
            return False
        return any(marker in text for marker in no_info_markers)

    combined_answer = str(response_data.get("combined_answer", "") or "").strip()
    if _contains_no_info_marker(combined_answer):
        return True

    answers = response_data.get("answers", [])
    if isinstance(answers, list) and answers:
        first_answer = answers[0]
        if isinstance(first_answer, dict):
            answer_text = str(first_answer.get("text", "") or "").strip()
        else:
            answer_text = str(first_answer or "").strip()
        if _contains_no_info_marker(answer_text):
            return True

    message = str(response_data.get("message", "") or "").strip()
    return _contains_no_info_marker(message)


def _build_completion_data(response_data: dict, final_session_id: str) -> dict:
    """Build the SSE completion event exactly as the old blocking path did."""
    combined_answer = response_data.get("combined_answer", "")
    answers = response_data.get("answers", [])

    if combined_answer:
        full_text = combined_answer
    elif isinstance(answers, list) and answers:
        first = answers[0]
        full_text = first.get("text", "") if isinstance(first, dict) else str(first)
    else:
        full_text = response_data.get("message", "No relevant information found.")

    return {
        "type": "answer",
        "data": {"text": full_text},
        "is_partial": False,
        "session_id": final_session_id,
        "answers": answers,
        "combined_answer": combined_answer,
        "document_references": response_data.get("document_references", []),
        "suggestions": response_data.get("suggestions", []),
    }


def stream_chat_message(request):
    """Streaming endpoint for chat messages using Server-Sent Events.

    The RAG pipeline runs on the GPU celery-rag worker. LLM answer tokens are
    relayed back here over a Redis pub/sub channel and forwarded to the
    browser as SSE the moment they are generated.
    """
    try:
        question = request.GET.get("question", "").strip()
        session_id = request.GET.get("session_id")
        file_type = request.GET.get("file_type")
        doc_id = request.GET.get("doc_id")

        logger.info(
            f"Streaming request: question={question}..., file_type={file_type}, doc_id={doc_id}"
        )

        if not question:
            logger.error("No question provided for streaming")
            return StreamingHttpResponse(
                f"data: {json.dumps({'type': 'error', 'message': 'Question is required'})}\n\n",
                content_type="text/event-stream",
            )

        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        token = None

        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
            logger.info("Token extracted from Authorization header")
        else:
            token = request.GET.get("token")
            if token:
                logger.warning(
                    "Token extracted from query parameter - this is deprecated and insecure"
                )

        if not token:
            logger.error("No authentication token provided for streaming")
            return StreamingHttpResponse(
                f"data: {json.dumps({'type': 'error', 'message': 'Authentication required'})}\n\n",
                content_type="text/event-stream",
            )

        from django.contrib.auth import get_user_model
        from rest_framework_simplejwt.tokens import AccessToken

        try:
            access_token = AccessToken(token)
            user_id = access_token["user_id"]
            User = get_user_model()
            user = User.objects.get(id=user_id)
            request.user = user
        except Exception as e:
            logger.error(f"Invalid authentication token: {e}")
            return StreamingHttpResponse(
                f"data: {json.dumps({'type': 'error', 'message': 'Invalid authentication token'})}\n\n",
                content_type="text/event-stream",
            )

        logger.info(
            f"Starting streaming response for question: {question}, file_type={file_type}, doc_id={doc_id}"
        )

        from .tasks import process_rag_query
        from base.services.stream_bus import channel_for, get_client

        stream_id = str(uuid.uuid4())
        pubsub = get_client().pubsub()
        pubsub.subscribe(channel_for(stream_id))
        try:
            async_result = process_rag_query.delay(
                question=question,
                file_type=file_type,
                user_token=token,
                session_id=session_id,
                doc_id=doc_id,
                stream_id=stream_id,
            )
        except Exception as e:
            logger.error(f"Failed to enqueue RAG worker task: {e}")
            try:
                pubsub.close()
            except Exception:
                pass
            return StreamingHttpResponse(
                f"data: {json.dumps({'type': 'error', 'message': 'RAG worker unavailable. Please try again.'})}\n\n",
                content_type="text/event-stream",
            )
        logger.info(f"RAG worker task enqueued: task={async_result.id} stream={stream_id}")

        handler = AnswerUserQueryHandler()

        def generate_stream():
            try:
                yield f"data: {json.dumps({'type': 'start'})}\n\n"

                for event in listen(stream_id, timeout=STREAM_DELEGATE_TIMEOUT, pubsub=pubsub):
                    event_type = event.get("type")

                    if event_type == "token":
                        text = event.get("text") or ""
                        if text:
                            yield f"data: {json.dumps({'type': 'answer', 'data': {'text': text}, 'is_partial': True})}\n\n"

                    elif event_type == "complete":
                        response_data = event.get("data") or {}
                        if not isinstance(response_data, dict):
                            response_data = {}
                        if "suggestions" not in response_data:
                            response_data["suggestions"] = []

                        try:
                            result = handler.persist_result(
                                user=request.user,
                                question=question,
                                session_id=session_id,
                                input_type="text",
                                missing_session_policy="create",
                                bot_response=response_data,
                            )
                            final_session_id = str(result.session.id)
                        except Exception as e:
                            logger.error(f"Failed to persist chat message: {e}")
                            final_session_id = session_id or ""

                        completion_data = _build_completion_data(response_data, final_session_id)
                        yield f"data: {json.dumps(completion_data)}\n\n"
                        yield f"data: {json.dumps({'type': 'done'})}\n\n"
                        return

                    elif event_type == "error":
                        message = event.get("message", "RAG worker failed to answer the question")
                        logger.error(f"RAG worker error: {message}")
                        yield f"data: {json.dumps({'type': 'error', 'message': message})}\n\n"
                        return

                yield f"data: {json.dumps({'type': 'error', 'message': 'The answer took too long to generate. Please try again.'})}\n\n"

            except TimeoutError:
                logger.error(
                    f"RAG worker timed out answering question='{question[:80]}...' after {STREAM_DELEGATE_TIMEOUT}s"
                )
                yield f"data: {json.dumps({'type': 'error', 'message': 'The answer took too long to generate. Please try again.'})}\n\n"
            except GeneratorExit:
                logger.info("Client disconnected during streaming")
            except Exception as e:
                logger.error(f"Error in streaming: {e}")
                try:
                    yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
                except Exception:
                    pass

        response = StreamingHttpResponse(
            generate_stream(),
            content_type="text/event-stream",
        )
        response["Cache-Control"] = "no-store, no-cache, must-revalidate, proxy-revalidate"
        response["Pragma"] = "no-cache"
        response["Expires"] = "0"
        response["Access-Control-Allow-Origin"] = "*"
        response["Access-Control-Allow-Headers"] = (
            "Cache-Control, Authorization, Content-Type"
        )
        response["Access-Control-Allow-Methods"] = "GET, OPTIONS"
        return response

    except Exception as e:
        logger.error(f"Error setting up streaming: {e}")
        return StreamingHttpResponse(
            f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n",
            content_type="text/event-stream",
        )
