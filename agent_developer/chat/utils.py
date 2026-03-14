from base.services.audio.setup import allowed_file, audio_prompt_response
from django.http import JsonResponse
import os
import tempfile
import subprocess
from base.services.agent.rag.providers import RagProviders
from base.services.agent.rag.queue_manager import enqueue_query, get_query_queue, get_query_result


def ask_question(question, file_type=None, user_token=None, session_id=None, doc_id=None, async_processing=False, priority=5):
    """
    Process a question through the RAG pipeline.
    
    Args:
        question: User's question
        file_type: Optional document type filter
        user_token: User authentication token
        session_id: Chat session ID
        doc_id: Specific document to search
        async_processing: If True, enqueue for async processing and return job_id
        priority: Lower number = higher priority (1 = highest), only for async
        
    Returns:
        If async_processing=False: Answer dict (current behavior)
        If async_processing=True: Dict with job_id for polling
    """
    if async_processing:
        job_id = enqueue_query(
            question=question,
            file_type=file_type,
            user_token=user_token,
            session_id=session_id,
            doc_id=doc_id,
            priority=priority,
        )
        return {"job_id": job_id, "status": "queued"}
    
    # Original synchronous behavior
    rag = RagProviders()
    if file_type:
        answer = rag.generative_service.response(question=question, file_type=file_type, user_token=user_token, session_id=session_id, doc_id=doc_id)
    else:
        answer = rag.generative_service.response(question=question, user_token=user_token, session_id=session_id, doc_id=doc_id)
    return answer

def audio_processing(file_path):
    print(f"[AUDIO_PROCESSING] Starting with file: {file_path}")
    
    if not allowed_file(file_path):
        print(f"[AUDIO_PROCESSING] File extension not allowed: {file_path}")
        return JsonResponse({"error": "Invalid file format"}, status=400)
    
    print(f"[AUDIO_PROCESSING] File extension allowed")
    try:
        # Check if file is WebM and needs conversion
        # If file has no extension, assume it's WebM (from blob upload)
        converted_file_path = file_path
        temp_file = None
        
        is_webm = file_path.lower().endswith(".webm") or ("." not in os.path.basename(file_path))

        if is_webm:
            print(f"[AUDIO_PROCESSING] Converting WebM to WAV")
            # Create temporary WAV file
            temp_file = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
            converted_file_path = temp_file.name
            temp_file.close()

            # Convert using ffmpeg
            command = [
                "ffmpeg",
                "-i",
                file_path,
                "-acodec",
                "pcm_s16le",  # 16-bit PCM
                "-ar",
                "16000",  # 16kHz sample rate
                "-ac",
                "1",  # Mono
                "-y",  # Overwrite output file
                converted_file_path,
            ]

            result = subprocess.run(command, capture_output=True, text=True)
            if result.returncode != 0:
                raise Exception(f"FFmpeg conversion failed: {result.stderr}")

            print(f"Converted WebM to WAV: {converted_file_path}")

        # Check if converted file exists before transcription
        if not os.path.exists(converted_file_path):
            raise Exception(
                f"File not found for transcription: {converted_file_path}"
            )

        # Process the audio file (original or converted)
        print(f"[AUDIO_PROCESSING] Calling audio_prompt_response")
        transcription_text = audio_prompt_response(converted_file_path)

        # Clean up temporary file if created
        if temp_file and os.path.exists(converted_file_path):
            os.unlink(converted_file_path)

        # Only return valid transcription, not error strings
        if not transcription_text or transcription_text.startswith("Error"):
            raise Exception(
                f"Transcription failed or returned error: {transcription_text}"
            )

        print("Transcription: ", transcription_text)
        return transcription_text

    except Exception as e:
        # Clean up temporary file if exists
        if (
            "temp_file" in locals()
            and temp_file
            and os.path.exists(converted_file_path)
        ):
            os.unlink(converted_file_path)

        print(f"Error in audio processing: {e}")
        import traceback
        traceback.print_exc()
        return JsonResponse(
            {"error": f"Audio processing failed: {str(e)}"},
            status=503,
        )







