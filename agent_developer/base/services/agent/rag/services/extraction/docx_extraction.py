from markitdown import MarkItDown
import re
import os
import logging
import uuid
import hashlib
from django.conf import settings
from langchain_core.documents import Document as LangChainDocument
import requests
import tempfile
from markdownify import markdownify as html2md


def convert_docx_to_pdf(file_bytes: bytes, file_name: str) -> bytes | None:
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.docx') as temp_file:
            temp_file.write(file_bytes)
            temp_file_path = temp_file.name

        try:
            with open(temp_file_path, "rb") as f:
                r = requests.post(settings.DOC_CONVERTER_URL, files={"file": f})

            if r.status_code == 200:
                print(f"Successfully converted DOCX to PDF: {file_name}")
                return r.content
            else:
                print(f"PDF conversion failed for {file_name}: HTTP {r.status_code}")
                return None

        finally:
            os.unlink(temp_file_path)

    except requests.exceptions.RequestException as e:
        print(f"Network error during PDF conversion for {file_name}: {str(e)}")
        return None
    except Exception as e:
        print(f"Error during PDF conversion for {file_name}: {str(e)}")
        return None


def chunk_by_headers(markdown_text: str):
    """
    Split markdown text by headers into chunks.
    Preserves table formatting and newlines.
    """
    chunks = []
    current_header = None
    current_level = None
    current_content_lines = []
    preamble_lines = []

    for line in markdown_text.splitlines():
        m = re.match(r'^(#{1,4})\s+(.*)', line)
        if m:
            if current_header is not None:
                # Join content preserving all newlines (important for tables)
                content = "\n".join(current_content_lines)
                chunks.append({
                    "header": current_header,
                    "level": current_level,
                    "content": content,
                    "has_table": any("|" in c for c in current_content_lines)
                })
            elif preamble_lines:
                content = "\n".join(preamble_lines)
                chunks.append({
                    "header": "Content",
                    "level": 1,
                    "content": content,
                    "has_table": False
                })
            current_level = len(m.group(1))
            current_header = m.group(2).strip()
            current_content_lines = []
        else:
            if current_header is None:
                preamble_lines.append(line)
            else:
                current_content_lines.append(line)

    # Process final chunk
    if current_header is not None:
        content = "\n".join(current_content_lines)
        chunks.append({
            "header": current_header,
            "level": current_level,
            "content": content,
            "has_table": any("|" in c for c in current_content_lines)
        })
    elif preamble_lines:
        content = "\n".join(preamble_lines)
        chunks.append({
            "header": "Content",
            "level": 1,
            "content": content,
            "has_table": False
        })

    return chunks

def convert_tab_separated_to_markdown_table(text: str) -> str:
    """
    Convert tab-separated table format to proper markdown pipe table format.
    Handles cases like:
      Header1\tHeader2\tHeader3
      ---\t---\t---
      Data1\tData2\tData3
    Converts to:
      | Header1 | Header2 | Header3 |
      | --- | --- | --- |
      | Data1 | Data2 | Data3 |
    """
    lines = text.split('\n')
    result_lines = []
    
    i = 0
    while i < len(lines):
        line = lines[i]
        
        # Check if line uses tabs (tab-separated table format)
        if '\t' in line and not line.startswith('|'):
            # Count tabs to determine if this looks like a table
            tab_count = line.count('\t')
            
            # Check if next line is a separator (contains --- or === with tabs)
            is_table = False
            if i + 1 < len(lines):
                next_line = lines[i + 1]
                if '\t' in next_line and ('---' in next_line or '===' in next_line):
                    is_table = True
            
            # Also check if it looks like table data (multiple columns)
            if tab_count >= 2:
                # Convert to markdown pipe format
                cells = line.split('\t')
                formatted_cells = [cell.strip() for cell in cells]
                markdown_line = '| ' + ' | '.join(formatted_cells) + ' |'
                result_lines.append(markdown_line)
            else:
                result_lines.append(line)
        else:
            result_lines.append(line)
        
        i += 1
    
    return '\n'.join(result_lines)


def sanitize_content(text: str) -> str:
    """
    Sanitize content while preserving table structure.
    """
    if not text:
        return ""
    
    # Remove zero-width characters but preserve structure
    text = text.replace('\u200b', '').replace('\ufeff', '')
    # Replace non-breaking spaces with regular spaces
    text = text.replace('\xa0', ' ')
    
    # Convert HTML tables to markdown if present
    try:
        if '<table' in text or '</table>' in text:
            text = html2md(text, heading_style="ATX")
    except Exception:
        pass
    
    # Normalize line endings
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    
    # Convert tab-separated tables to markdown pipe tables
    text = convert_tab_separated_to_markdown_table(text)
    
    # Fix table formatting (preserves newlines)
    text = fix_markdown_tables(text)
    
    return text


def fix_markdown_tables(text: str) -> str:
    """
    Fix markdown tables by ensuring proper formatting.
    Only fixes alignment issues, preserves original structure.
    """
    if not text or '|' not in text:
        return text
    
    lines = text.split('\n')
    result_lines = []
    table_buffer = []
    in_table = False
    
    for line in lines:
        stripped = line.strip()
        # Check if line looks like a table row
        if stripped.startswith('|') and stripped.endswith('|'):
            in_table = True
            table_buffer.append(line)
        else:
            if in_table and table_buffer:
                # Process collected table lines
                fixed_table = fix_table_alignment(table_buffer)
                result_lines.extend(fixed_table)
                table_buffer = []
                in_table = False
            result_lines.append(line)
    
    # Process any remaining table lines
    if table_buffer:
        fixed_table = fix_table_alignment(table_buffer)
        result_lines.extend(fixed_table)
    
    return '\n'.join(result_lines)


def fix_table_alignment(table_lines: list) -> list:
    """
    Fix table alignment while preserving structure.
    Ensures all rows have consistent column count and proper | delimiters.
    """
    if not table_lines:
        return table_lines
    
    # Parse all rows
    rows = []
    for line in table_lines:
        stripped = line.strip()
        if stripped.startswith('|') and stripped.endswith('|'):
            # Split by | and remove empty first/last elements
            cells = [c.strip() for c in stripped.split('|')[1:-1]]
            rows.append(cells)
        else:
            # Keep non-table lines as-is
            rows.append([stripped])
    
    if not rows:
        return table_lines
    
    def is_separator_row(row):
        """Check if row is a markdown table separator"""
        if len(row) == 0:
            return False
        return all(
            re.match(r'^[:\-]\-*[:\-]*$', c.strip()) or c.strip() == '' 
            for c in row
        )
    
    # Find header and separator positions
    header_idx = -1
    separator_idx = -1
    
    for i, row in enumerate(rows):
        if is_separator_row(row) and separator_idx == -1:
            separator_idx = i
        elif header_idx == -1 and not is_separator_row(row) and any(c.strip() for c in row):
            header_idx = i
    
    # Determine number of columns from header or first row
    num_cols = 0
    if header_idx >= 0:
        num_cols = len(rows[header_idx])
    elif rows:
        num_cols = max(len(row) for row in rows)
    
    if num_cols == 0:
        return table_lines
    
    # Normalize all rows to have consistent column count
    normalized_rows = []
    for i, row in enumerate(rows):
        if is_separator_row(row):
            # Always add standard separator
            normalized_rows.append(['---'] * num_cols)
        else:
            # Pad or truncate cells
            if len(row) < num_cols:
                row = row + [''] * (num_cols - len(row))
            elif len(row) > num_cols:
                row = row[:num_cols]
            normalized_rows.append(row)
    
    # Calculate column widths for alignment (minimum 3 chars)
    max_widths = []
    for i in range(num_cols):
        col_widths = [len(str(row[i])) for row in normalized_rows if i < len(row)]
        max_widths.append(max(col_widths) if col_widths else 3)
        max_widths[i] = max(max_widths[i], 3)  # Minimum width
    
    # Format each row
    result = []
    for row in normalized_rows:
        formatted_cells = []
        for i, cell in enumerate(row):
            if i < len(max_widths):
                formatted_cells.append(str(cell).ljust(max_widths[i]))
        result.append('| ' + ' | '.join(formatted_cells) + ' |')
    
    return result


def deterministic_id(header: str, content: str) -> str:
    h = hashlib.sha256()
    h.update(header.encode('utf-8'))
    h.update(b"\n")
    h.update(content.encode('utf-8'))
    digest = h.digest()
    u = uuid.UUID(bytes=digest[:16])
    return str(u)


def extract_markitdown_to_langchain_docs(file_bytes: bytes, file_id: str, file_name: str):
    """
    Extract DOCX content and convert to LangChain documents.
    Preserves table formatting and structure.
    Uses markdown header prefix (#, ##, ###) based on header level.
    """
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix='.docx') as temp_file:
            temp_file.write(file_bytes)
            temp_file_path = temp_file.name

        try:
            md = MarkItDown()
            result = md.convert(temp_file_path)
            markdown_text = result.text_content
        finally:
            os.unlink(temp_file_path)

        chunks = chunk_by_headers(markdown_text)

        documents = []
        for i, chunk in enumerate(chunks):
            raw_content = chunk.get('content', '') or ''
            header_text = chunk.get('header', '')
            header_level = chunk.get('level', 1)
            has_table = chunk.get('has_table', False)
            
            content = sanitize_content(raw_content)

            detected_lang = 'km' if any('\u1780' <= char <= '\u17FF' for char in content) else 'en'

            header_prefix = '#' * header_level
            if content:
                page_content_val = f"{header_prefix} {header_text}\n\n{content}"
            else:
                page_content_val = f"{header_prefix} {header_text}"

            documents.append(LangChainDocument(
                page_content=page_content_val,
                metadata={
                    'source': file_id,
                    'chunk_id': deterministic_id(header_text, content),
                    'file_name': file_name,
                    'language': detected_lang,
                    'extraction_method': 'markitdown',
                    'header': header_text,
                    'header_level': header_level,
                    'chunk_index': i,
                    'has_table': has_table,
                    'content': content,
                }
            ))

        print(f"Successfully extracted DOCX {file_name}: {len(documents)} chunks using MarkItDown")
        return documents

    except Exception as e:
        print(f"Error in extract_markitdown_to_langchain_docs for {file_name}: {str(e)}")
        logging.exception("Detailed error in MarkItDown extraction")
        raise

def extract_word_to_langchain_docs(file_bytes: bytes, file_id: str, file_name: str):
    """Extract Word document to LangChain documents using MarkItDown"""
    return extract_markitdown_to_langchain_docs(file_bytes, file_id, file_name)


def extract_word_to_pdf_langchain_docs(file_bytes: bytes, file_id: str, file_name: str):
    """Extract Word document via PDF conversion (fallback) - currently same as above"""
    return extract_markitdown_to_langchain_docs(file_bytes, file_id, file_name)


def save_extraction(docx_path: str, output_md_path: str | None = None):
    try:
        with open(docx_path, 'rb') as f:
            file_bytes = f.read()

        documents = extract_markitdown_to_langchain_docs(file_bytes, os.path.basename(docx_path), os.path.basename(docx_path))

        combined_content = ""
        for i, doc in enumerate(documents):
            if i > 0:
                combined_content += "\n\n"
            combined_content += doc.page_content

        if output_md_path is None:
            output_md_path = docx_path.replace('.docx', '.md')

        os.makedirs(os.path.dirname(output_md_path), exist_ok=True) if os.path.dirname(output_md_path) else None
        with open(output_md_path, "w", encoding="utf-8") as f:
            f.write(combined_content)

        print("Extraction test completed")
        print(f"Input DOCX : {docx_path}")
        print(f"Output MD  : {output_md_path}")
        print(f"Characters: {len(combined_content)}")
        print(f"Words     : {len(combined_content.split())}")
        print(f"Chunks    : {len(documents)}")

    except Exception as e:
        print(f"Error in save_extraction: {str(e)}")
        raise
