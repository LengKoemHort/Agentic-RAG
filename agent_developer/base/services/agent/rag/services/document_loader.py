import logging
import threading
from .token_logger import TokenLogger
from langchain_text_splitters import RecursiveCharacterTextSplitter, MarkdownHeaderTextSplitter
from ..config import CHUNK_SIZE, CHUNK_OVERLAP
logger = logging.getLogger(__name__)
from langchain_core.documents import Document as LangChainDocument
from typing import List
import os
import io
import uuid
import re
# Additional imports for new file types
from pptx import Presentation  # For PowerPoint files
import openpyxl  # For XLSX files
import xlrd  # For XLS files
import pandas as pd  # For CSV/TSV files


class DocumentLoaderService:
    """LangChain document loading """

    _instance = None
    _lock = threading.Lock()

    def __new__(cls, *args, **kwargs):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
        return cls._instance

    def __init__(self):
        if not hasattr(self, '_initialized'):
            self._initialized = True
            self.token_logger = TokenLogger("logdata/token_usage.csv")
            # self.configure_langsmith()

            # Text Splitters - using langchain_text_splitters for better table and structure handling
            self.text_splitter = RecursiveCharacterTextSplitter(
                chunk_size=CHUNK_SIZE,
                chunk_overlap=CHUNK_OVERLAP,
            )

            # Markdown-aware splitter for structured content
            self.markdown_splitter = MarkdownHeaderTextSplitter(
                headers_to_split_on=[
                    ("#", "Header 1"),
                    ("##", "Header 2"),
                    ("###", "Header 3"),
                    ("####", "Header 4"),
                ]
            )

    def _deduplicate_pdf_content(self, langchain_docs: List[LangChainDocument]) -> List[LangChainDocument]:
        """
        Remove duplicate content from PDF pages.
        This handles cases where the same content appears on multiple pages.
        """
        if not langchain_docs:
            return langchain_docs

        seen_content = set()
        unique_docs = []
        
        for doc in langchain_docs:
            # Create a hash of the content to detect duplicates
            content_hash = hash(doc.page_content.strip())
            
            # Also check for similar content (allowing for minor variations)
            content_normalized = re.sub(r'\s+', ' ', doc.page_content.strip().lower())
            
            if content_hash not in seen_content and len(content_normalized) > 100:  # Skip very short content
                seen_content.add(content_hash)
                unique_docs.append(doc)
            else:
                logger.debug(f"Skipping duplicate content on page {doc.metadata.get('page', 'unknown')}")

        logger.info(f"Deduplication: {len(langchain_docs)} -> {len(unique_docs)} documents")
        return unique_docs

    def load_pdf(self, file_byte: bytes, file_id: str, file_name: str):
        """Loading PDF using direct extraction first, with Surya as fallback"""
        logger.info(f"Starting PDF loading for {file_name} (ID: {file_id})")

        # Only use Surya OCR for PDF extraction, skip direct extraction and conversion
        try:
            logger.info(f"Extracting PDF using Surya OCR only for {file_name}")
            from .extraction.surya_docling import extract_pdf_to_langchain_docs

            langchain_docs = extract_pdf_to_langchain_docs(
                file_bytes=file_byte,
                file_id=file_id,
                file_name=file_name,
                max_pages=None,  # Process all pages
                use_layout=True
            )

            if langchain_docs:
                print(f"Successfully processed PDF {file_name} using Surya OCR: {len(langchain_docs)} chunks")

                # Deduplicate content to handle repetitive pages
                langchain_docs = self._deduplicate_pdf_content(langchain_docs)

                # Log the processing
                total_chars = sum(len(doc.page_content) for doc in langchain_docs)
                total_words = sum(len(doc.page_content.split()) for doc in langchain_docs)

                self.token_logger.log_aggregated_tokens(
                    model="surya_ocr",
                    operation="pdf_processing_complete",
                    total_input_tokens=0,
                    total_output_tokens=0,
                    meta_json={
                        "file_name": file_name,
                        "file_id": file_id,
                        "total_chunks": len(langchain_docs),
                        "extraction_method": "surya_ocr_only",
                        "total_characters": total_chars,
                        "total_words": total_words
                    }
                )

                return langchain_docs
            else:
                print(f"No content extracted from PDF {file_name} using Surya OCR")
                return []

        except Exception as e:
            logger.error(f"Surya OCR failed for PDF {file_name}: {str(e)}")
            return []

    def _chunks_to_documents(self, chunks, file_id: str, file_name: str, page=1, extra_metadata=None):
        """
        Build LangChainDocument objects from raw text chunks, detecting the
        language of each chunk. ``extra_metadata`` may be a dict (merged into
        every chunk's metadata) or a callable ``idx -> dict`` for per-chunk
        values (e.g. ``chunk_index``).
        """
        docs = []
        for idx, chunk in enumerate(chunks):
            metadata = {
                'source': file_id,
                'chunk_id': str(uuid.uuid4()),
                'page': page,
                'file_name': file_name,
                'language': self.detect_languages(chunk),
            }
            if callable(extra_metadata):
                metadata.update(extra_metadata(idx))
            elif extra_metadata:
                metadata.update(extra_metadata)
            docs.append(LangChainDocument(page_content=chunk, metadata=metadata))
        return docs

    def load_text(self, file_bytes: bytes, file_id: str, file_name: str):
        """Load and chunk text files (txt, md)"""
        try:
            # Decode bytes to text
            text = file_bytes.decode('utf-8')

            # Split text into chunks
            chunks = self.text_splitter.split_text(text)

            # Text files are single page
            return self._chunks_to_documents(chunks, file_id, file_name, page=1)

        except Exception as e:
            print(f"Error loading text file: {str(e)}")
            return []

    def load_word(self, file_bytes: bytes, file_id: str, file_name: str):
        """Load and chunk Word documents using the single DOCX parser path (no fallback)."""
        try:
            from .extraction.docx_extraction import extract_word_to_langchain_docs

            langchain_docs = extract_word_to_langchain_docs(
                file_bytes=file_bytes,
                file_id=file_id,
                file_name=file_name,
            )

            if not langchain_docs:
                logger.warning(f"No content extracted from Word document {file_name}")
                return []

            print(
                f"Successfully processed Word document {file_name} "
                f"using deterministic DOCX parser: {len(langchain_docs)} chunks"
            )
            return langchain_docs
        except Exception as e:
            logger.error(f"Word extraction failed for {file_name}: {e}")
            return []

    def detect_languages(self, text:str):
        """Detect primary script for input text using a single deterministic path."""
        cleaned_text = re.sub(r"[^\w\s]", " ", text).strip()
        if not cleaned_text:
            return "en"

        khmer_count = sum(1 for char in cleaned_text if "\u1780" <= char <= "\u17FF")
        latin_count = sum(
            1 for char in cleaned_text if ("a" <= char.lower() <= "z") or char.isdigit()
        )

        if khmer_count and latin_count:
            total = khmer_count + latin_count
            khmer_ratio = khmer_count / total
            latin_ratio = latin_count / total
            if khmer_ratio >= 0.15 and latin_ratio >= 0.15:
                return "multi"

        if khmer_count > 0:
            return "km"

        return "en"

    def load_presentation(self, file_bytes: bytes, file_id: str, file_name: str):
        """Load and chunk PowerPoint presentation files (PPTX, PPT)"""
        try:
            # Create a temporary file to work with PPTX
            import tempfile
            with tempfile.NamedTemporaryFile(delete=False, suffix='.pptx') as temp_file:
                temp_file.write(file_bytes)
                temp_file_path = temp_file.name

            try:
                # Load the presentation
                presentation = Presentation(temp_file_path)

                # Extract text per slide so each chunk can keep its real slide
                # number (used as 'page') instead of collapsing every chunk to page=1.
                langchain_docs = []
                slide_num = 0
                for slide in presentation.slides:
                    slide_num += 1
                    slide_text = []
                    for shape in slide.shapes:
                        if hasattr(shape, "text") and shape.text.strip():
                            slide_text.append(shape.text)
                    if not slide_text:
                        continue

                    slide_full_text = f"Slide {slide_num}: {' '.join(slide_text)}"
                    slide_chunks = self.text_splitter.split_text(slide_full_text)
                    langchain_docs.extend(
                        self._chunks_to_documents(slide_chunks, file_id, file_name, page=slide_num)
                    )

                if not langchain_docs:
                    print(f"No content found in presentation file: {file_name}")
                    return []

                return langchain_docs

            finally:
                # Clean up temporary file
                os.unlink(temp_file_path)

        except Exception as e:
            print(f"Error loading presentation file: {str(e)}")
            return []

    def load_spreadsheet(self, file_bytes: bytes, file_id: str, file_name: str):
        """Load and chunk Excel spreadsheet files (XLSX, XLS)"""
        try:
            # Create a temporary file to work with Excel
            import tempfile
            with tempfile.NamedTemporaryFile(delete=False, suffix='.xlsx') as temp_file:
                temp_file.write(file_bytes)
                temp_file_path = temp_file.name

            try:
                # Try to load as XLSX first, then XLS
                try:
                    workbook = openpyxl.load_workbook(temp_file_path, data_only=True)
                    is_xlsx = True
                except:
                    # Fallback to XLS format
                    workbook = xlrd.open_workbook(temp_file_path)
                    is_xlsx = False

                # Extract text per sheet so each chunk can keep its real sheet
                # index (used as 'page') instead of collapsing every chunk to page=1.
                sheets_text = []
                if is_xlsx:
                    for sheet_name in workbook.sheetnames:
                        sheet = workbook[sheet_name]
                        sheet_text = [f"Sheet: {sheet_name}"]
                        for row in sheet.iter_rows(values_only=True):
                            row_text = [str(cell) for cell in row if cell is not None]
                            if row_text:
                                sheet_text.append(' | '.join(row_text))
                        sheets_text.append('\n'.join(sheet_text))
                else:
                    for sheet_idx in range(workbook.nsheets):
                        sheet = workbook.sheet_by_index(sheet_idx)
                        sheet_text = [f"Sheet: {sheet.name}"]
                        for row_idx in range(sheet.nrows):
                            row = sheet.row(row_idx)
                            row_text = [str(cell.value) for cell in row if cell.value is not None]
                            if row_text:
                                sheet_text.append(' | '.join(row_text))
                        sheets_text.append('\n'.join(sheet_text))

                langchain_docs = []
                for sheet_num, sheet_full_text in enumerate(sheets_text, 1):
                    if not sheet_full_text.strip():
                        continue
                    sheet_chunks = self.text_splitter.split_text(sheet_full_text)
                    langchain_docs.extend(
                        self._chunks_to_documents(sheet_chunks, file_id, file_name, page=sheet_num)
                    )

                if not langchain_docs:
                    print(f"No content found in spreadsheet file: {file_name}")
                    return []

                return langchain_docs

            finally:
                # Clean up temporary file
                os.unlink(temp_file_path)

        except Exception as e:
            print(f"Error loading spreadsheet file: {str(e)}")
            return []

    def load_csv_tsv(self, file_bytes: bytes, file_id: str, file_name: str, delimiter: str = ','):
        """Load and chunk CSV/TSV files"""
        try:
            # Decode bytes to text
            text = file_bytes.decode('utf-8', errors='ignore')

            # Parse CSV/TSV using pandas
            df = pd.read_csv(io.StringIO(text), delimiter=delimiter, engine='python')

            # Convert DataFrame to text representation
            text_content = [f"CSV File: {file_name}"]
            text_content.append("Headers: " + ', '.join(df.columns.tolist()))

            # Add each row as text
            for idx, row in df.iterrows():
                row_text = [f"{col}: {val}" for col, val in row.items() if pd.notna(val)]
                if row_text:
                    text_content.append(f"Row {idx + 1}: {' | '.join(row_text)}")

            full_text = '\n'.join(text_content)

            if not full_text.strip():
                print(f"No content found in CSV/TSV file: {file_name}")
                return []

            # Split text into chunks
            chunks = self.text_splitter.split_text(full_text)

            return self._chunks_to_documents(chunks, file_id, file_name, page=1)

        except Exception as e:
            print(f"Error loading CSV/TSV file: {str(e)}")
            return []

