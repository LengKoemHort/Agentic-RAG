from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from flask import Flask, request, send_file
import logging
import os
import tempfile
import threading
import time
import traceback
import uuid

try:
    import pythoncom
    import pywintypes
    from win32com.client import DispatchEx
except ImportError:
    pythoncom = None
    pywintypes = None
    DispatchEx = None

try:
    import psutil
except ImportError:
    psutil = None

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
DOC_CONVERTER_HOST = os.environ.get("DOC_CONVERTER_HOST", "0.0.0.0")
DOC_CONVERTER_PORT = int(os.environ.get("DOC_CONVERTER_PORT", "5000"))
# Keep this below the Django-side DOC_CONVERTER_TIMEOUT_SECONDS (default 120s)
# so a hung export fails fast here instead of the caller timing out first.
CONVERSION_TIMEOUT_SECONDS = int(os.environ.get("DOC_CONVERTER_CONVERSION_TIMEOUT_SECONDS", "90"))

WORD_EXPORT_FORMAT_PDF = 17
WORD_EXPORT_OPTIMIZE_FOR_PRINT = 0
WORD_EXPORT_ALL_DOCUMENT = 0
WORD_EXPORT_DOCUMENT_CONTENT = 0
WORD_EXPORT_CREATE_HEADINGS = 1
WORD_AUTOMATION_SECURITY_FORCE_DISABLE = 3

conversion_lock = threading.Lock()
# Single worker: Word COM automation is not safe to run concurrently, and a
# dedicated executor lets us abandon a hung export (via future.result(timeout=...))
# without blocking the request thread forever.
_conversion_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="word-export")


def _snapshot_winword_pids():
    if psutil is None:
        return set()
    return {
        p.pid for p in psutil.process_iter(["name"])
        if (p.info.get("name") or "").upper() == "WINWORD.EXE"
    }


def _kill_hung_winword(pids_before):
    if psutil is None:
        logger.warning(
            "psutil not installed; cannot force-kill a hung WINWORD.EXE process. "
            "Install it with `pip install psutil`."
        )
        return
    for pid in _snapshot_winword_pids() - pids_before:
        try:
            psutil.Process(pid).kill()
            logger.warning("Force-killed hung WINWORD.EXE (pid=%s)", pid)
        except Exception as exc:
            logger.warning("Could not kill WINWORD.EXE pid=%s: %s", pid, exc)


def _cleanup_file(path, retries=6, delay=0.5):
    if not path:
        return

    for attempt in range(retries + 1):
        try:
            if os.path.exists(path):
                os.remove(path)
                logger.info("Cleaned up: %s", path)
            return
        except Exception as exc:
            if attempt < retries:
                time.sleep(delay)
            else:
                logger.warning("Could not remove %s: %s", path, exc)


def _export_with_word(input_path, output_path):
    if pythoncom is None or DispatchEx is None:
        raise RuntimeError(
            "Microsoft Word COM automation is unavailable. Install pywin32 and run this service on Windows with Word installed."
        )

    word = None
    document = None
    pythoncom.CoInitialize()

    try:
        word = DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0

        try:
            word.AutomationSecurity = WORD_AUTOMATION_SECURITY_FORCE_DISABLE
        except Exception as exc:
            logger.warning("Could not set Word automation security: %s", exc)

        document = word.Documents.Open(
            FileName=input_path,
            ConfirmConversions=False,
            ReadOnly=True,
            AddToRecentFiles=False,
            Visible=False,
            OpenAndRepair=True,
            NoEncodingDialog=True,
        )

        document.ExportAsFixedFormat(
            OutputFileName=output_path,
            ExportFormat=WORD_EXPORT_FORMAT_PDF,
            OpenAfterExport=False,
            OptimizeFor=WORD_EXPORT_OPTIMIZE_FOR_PRINT,
            Range=WORD_EXPORT_ALL_DOCUMENT,
            From=1,
            To=1,
            Item=WORD_EXPORT_DOCUMENT_CONTENT,
            IncludeDocProps=True,
            KeepIRM=True,
            CreateBookmarks=WORD_EXPORT_CREATE_HEADINGS,
            DocStructureTags=True,
            BitmapMissingFonts=True,
            UseISO19005_1=True,
        )
    except Exception as exc:
        if pywintypes is not None and isinstance(exc, pywintypes.com_error):
            raise RuntimeError(f"Word COM export failed: {exc}") from exc
        raise
    finally:
        if document is not None:
            try:
                document.Close(False)
            except Exception as exc:
                logger.warning("Could not close Word document cleanly: %s", exc)

        if word is not None:
            try:
                word.Quit()
            except Exception as exc:
                logger.warning("Could not quit Word cleanly: %s", exc)

        try:
            pythoncom.CoUninitialize()
        except Exception:
            pass


@app.route("/convert", methods=["POST"])
def convert_docx():
    if "file" not in request.files:
        return {"error": "No file provided"}, 400

    file = request.files["file"]
    if not file.filename:
        return {"error": "No filename provided"}, 400

    uid = str(uuid.uuid4())
    temp_dir = tempfile.gettempdir()
    original_ext = os.path.splitext(file.filename)[1].lower() or ".docx"
    input_path = os.path.abspath(os.path.join(temp_dir, f"{uid}{original_ext}"))
    output_path = os.path.abspath(os.path.join(temp_dir, f"{uid}.pdf"))
    started_at = time.time()

    try:
        logger.info("Starting conversion: file=%s, uid=%s", file.filename, uid)
        file.save(input_path)
        logger.info("File saved to: %s", input_path)

        with conversion_lock:
            logger.info("Converting %s to %s via Word COM", input_path, output_path)
            pids_before = _snapshot_winword_pids()
            future = _conversion_executor.submit(_export_with_word, input_path, output_path)
            try:
                future.result(timeout=CONVERSION_TIMEOUT_SECONDS)
            except FutureTimeoutError:
                logger.error(
                    "Word COM export timed out after %ss for %s; force-killing hung WINWORD.EXE",
                    CONVERSION_TIMEOUT_SECONDS,
                    file.filename,
                )
                _kill_hung_winword(pids_before)
                _cleanup_file(input_path)
                _cleanup_file(output_path)
                return {
                    "error": f"Conversion timed out after {CONVERSION_TIMEOUT_SECONDS}s",
                    "type": "ConversionTimeout",
                }, 504

        if not os.path.exists(output_path):
            logger.error("PDF file not created at: %s", output_path)
            return {"error": "PDF file was not created"}, 500

        pdf_size = os.path.getsize(output_path)
        if pdf_size == 0:
            logger.error("Generated PDF is empty: %s", output_path)
            return {"error": "Generated PDF is empty"}, 500

        logger.info(
            "Conversion successful: %s (%s bytes) in %.2fs",
            output_path,
            pdf_size,
            time.time() - started_at,
        )

        # Delete the temp files only AFTER the PDF has finished streaming to the
        # client — removing them now would fail with WinError 32 (file in use)
        # because send_file holds the handle open while it streams.
        response = send_file(
            output_path,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"{os.path.splitext(file.filename)[0]}.pdf",
            max_age=0,
        )
        response.call_on_close(lambda: _cleanup_file(input_path))
        response.call_on_close(lambda: _cleanup_file(output_path))
        return response
    except Exception as exc:
        logger.error("Conversion error: %s", exc)
        logger.error(traceback.format_exc())
        _cleanup_file(input_path)
        _cleanup_file(output_path)
        return {"error": str(exc), "type": type(exc).__name__}, 500


if __name__ == "__main__":
    logger.info(
        "Starting DOCX to PDF conversion server on %s:%s",
        DOC_CONVERTER_HOST,
        DOC_CONVERTER_PORT,
    )
    app.run(host=DOC_CONVERTER_HOST, port=DOC_CONVERTER_PORT, debug=False)
