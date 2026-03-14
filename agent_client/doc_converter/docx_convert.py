from flask import Flask, request, send_file
from docx2pdf import convert
import uuid, os, tempfile, time
import pythoncom
import logging
import traceback

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
DOC_CONVERTER_HOST = os.environ.get("DOC_CONVERTER_HOST", "0.0.0.0")
DOC_CONVERTER_PORT = int(os.environ.get("DOC_CONVERTER_PORT", "5000"))

@app.route("/convert", methods=["POST"])
def convert_docx():
    file = request.files["file"]
    uid = str(uuid.uuid4())
    temp_dir = tempfile.gettempdir()
    docx_path = os.path.join(temp_dir, f"{uid}.docx")
    pdf_path = os.path.join(temp_dir, f"{uid}.pdf")

    try:
        logger.info(f"Starting conversion: file={file.filename}, uid={uid}")
        
        # Save the uploaded file
        file.save(docx_path)
        logger.info(f"File saved to: {docx_path}")
        
        # Initialize COM for Windows
        pythoncom.CoInitialize()
        logger.info("COM initialized")
        
        # Convert DOCX to PDF
        logger.info(f"Converting {docx_path} to {pdf_path}")
        convert(docx_path, pdf_path)
        logger.info(f"Conversion successful: {pdf_path}")
        
        # Verify PDF exists
        if not os.path.exists(pdf_path):
            logger.error(f"PDF file not created at: {pdf_path}")
            return {"error": "PDF file was not created"}, 500
        
        # Send the PDF file
        logger.info(f"Sending PDF file, size: {os.path.getsize(pdf_path)} bytes")
        return send_file(
            pdf_path,
            as_attachment=True,
            download_name=f"{os.path.splitext(file.filename)[0]}.pdf"
        )
        
    except Exception as e:
        logger.error(f"Conversion error: {str(e)}")
        logger.error(traceback.format_exc())
        return {"error": str(e), "type": type(e).__name__}, 500
    finally:
        # Wait a bit for Office to release the file
        time.sleep(2)
        for path in [docx_path, pdf_path]:
            try:
                if os.path.exists(path):
                    os.remove(path)
                    logger.info(f"Cleaned up: {path}")
            except Exception as e:
                logger.warning(f"Could not remove {path}: {e}")
        
        try:
            pythoncom.CoUninitialize()
        except:
            pass

if __name__ == "__main__":
    logger.info(
        "Starting DOCX to PDF conversion server on %s:%s",
        DOC_CONVERTER_HOST,
        DOC_CONVERTER_PORT,
    )
    app.run(host=DOC_CONVERTER_HOST, port=DOC_CONVERTER_PORT, debug=False)
