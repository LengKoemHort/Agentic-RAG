import base64
import logging
import os
import time

from django.conf import settings

from base.services.agent.rag.config import SUPPORTED_EXTENSIONS
from base.services.agent.rag.providers import RagProviders

logger = logging.getLogger(__name__)


def clean_filename(filename):
    name, ext = os.path.splitext(filename)
    name = "".join(c if c.isalnum() or c in ("_", "-") else "_" for c in name)
    return f"{name}{ext}"


def generate_unique_filename(uploaded_file):
    original_name = clean_filename(uploaded_file.name)
    timestamp = int(time.time())
    name, ext = os.path.splitext(original_name)
    unique_name = f"{name}_{timestamp}{ext}"
    return unique_name


def upload_pdf_to_rag(
    file_path: str,
    file_id: str,
    file_name: str,
    file_type_id: str,
    file_type_name: str,
):
    """
    Read a file, encode it in base64, and upload it using RagProviders.

    Supports all file types defined in SUPPORTED_EXTENSIONS plus PDF.
    """
    with open(file_path, "rb") as file_handle:
        file_content = file_handle.read()
        base64_content = base64.b64encode(file_content).decode("utf-8")

    provider = RagProviders()
    return provider.upload_file(
        file_id=file_id,
        file_base64=base64_content,
        file_name=file_name,
        file_type=file_type_name,
        file_type_id=file_type_id,
    )


def delete_file_from_rag(file_id: str, file_type: str):
    """Delete all chunks for a file from the vector store."""
    provider = RagProviders()
    return provider.delete_file(file_id=file_id, file_type=file_type)


def deactivate_document_from_rag(file_id: str, file_type: str):
    """Deactivate a document in the RAG system."""
    provider = RagProviders()
    return provider.deactivate_document(file_id=file_id, file_type=file_type)


def activate_document_from_rag(file_id: str):
    """Activate a document in the RAG system."""
    provider = RagProviders()
    return provider.activate_document(file_id=file_id)


def is_supported_file_type(filename: str) -> tuple[bool, str]:
    """Check whether a filename is supported by the current ingestion stack."""
    file_ext = os.path.splitext(filename.lower())[1]

    for category, extensions in SUPPORTED_EXTENSIONS.items():
        if file_ext in extensions:
            return True, category

    if file_ext == ".pdf":
        return True, "pdf"

    return False, None


def get_supported_extensions() -> dict:
    """Return all supported extensions grouped by category."""
    supported = SUPPORTED_EXTENSIONS.copy()
    supported["pdf"] = [".pdf"]
    return supported


def get_all_supported_extensions_flat() -> list:
    """Return all supported extensions as a flat list."""
    extensions = []
    for category_extensions in SUPPORTED_EXTENSIONS.values():
        extensions.extend(category_extensions)
    extensions.append(".pdf")
    return extensions


def convert_to_pdf(input_path: str, output_path: str = None, timeout: int = None) -> str:
    """
    Convert a document to PDF using the conversion API.
    """
    import requests

    try:
        if not os.path.exists(input_path):
            raise FileNotFoundError(f"Input file does not exist: {input_path}")

        if output_path is None:
            input_dir = os.path.dirname(input_path)
            input_name = os.path.splitext(os.path.basename(input_path))[0]
            output_path = os.path.join(input_dir, f"{input_name}.pdf")

        os.makedirs(os.path.dirname(output_path), exist_ok=True)

        file_size_mb = os.path.getsize(input_path) / (1024 * 1024)
        logger.info("Input file size: %.1fMB", file_size_mb)

        if timeout is None:
            timeout = max(30, int(30 + (file_size_mb * 10)))
            logger.info(
                "Auto-calculated timeout: %s seconds (based on %.1fMB file)",
                timeout,
                file_size_mb,
            )
        else:
            logger.info("Using provided timeout: %s seconds", timeout)

        with open(input_path, "rb") as file_handle:
            response = requests.post(
                settings.DOC_CONVERTER_URL,
                files={"file": file_handle},
                timeout=timeout,
            )

        logger.info("API response status: %s", response.status_code)

        if response.status_code == 200:
            with open(output_path, "wb") as file_handle:
                file_handle.write(response.content)

            output_size_mb = os.path.getsize(output_path) / (1024 * 1024)
            logger.info(
                "Successfully converted %s to %s using API", input_path, output_path
            )
            logger.info("Output PDF size: %.1fMB", output_size_mb)
            return output_path

        error_msg = f"API conversion failed with status {response.status_code}"
        try:
            error_msg += f": {response.json()}"
        except Exception:
            error_msg += f": {response.text[:200]}"

        logger.error(error_msg)
        raise Exception(error_msg)

    except requests.exceptions.Timeout:
        logger.error(
            "Conversion API timeout (%ss) while converting %s (%.1fMB)",
            timeout,
            input_path,
            file_size_mb,
        )
        raise Exception(
            f"Conversion API timeout after {timeout}s - document may be too large or server is slow. Try again later."
        )
    except requests.exceptions.ConnectionError as exc:
        raise Exception(f"Cannot connect to conversion API server: {str(exc)}")
    except requests.exceptions.RequestException as exc:
        logger.error("Network error during PDF conversion: %s", str(exc))
        raise Exception(f"Failed to connect to conversion API: {str(exc)}")
    except Exception as exc:
        logger.error("Error converting document to PDF: %s", str(exc))
        raise


def get_pdf_version_path(document) -> str:
    """Return the path for the PDF version used by document viewing."""
    if not document.full_file_path:
        return None

    original_path = document.full_file_path
    return os.path.splitext(original_path)[0] + "_view.pdf"


def ensure_pdf_version_exists(document) -> bool:
    """Ensure a PDF version exists for the document viewer."""
    try:
        pdf_path = get_pdf_version_path(document)

        if not pdf_path:
            logger.warning("Cannot determine PDF path for document %s", document.id)
            return False

        if os.path.exists(pdf_path):
            return True

        if not document.full_file_path or not os.path.exists(document.full_file_path):
            logger.warning("Original file not found for document %s", document.id)
            return False

        logger.info("Converting document %s to PDF for viewing", document.id)
        convert_to_pdf(document.full_file_path, pdf_path)

        return os.path.exists(pdf_path)

    except Exception as exc:
        logger.error(
            "Error ensuring PDF version exists for document %s: %s",
            document.id,
            str(exc),
        )
        return False
