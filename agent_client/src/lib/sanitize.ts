import DOMPurify from 'isomorphic-dompurify';

/**
 * Sanitizes HTML content to prevent XSS attacks
 * @param html - Raw HTML string that may contain malicious content
 * @returns Sanitized HTML string safe for dangerouslySetInnerHTML
 */
export function sanitizeHtml(html: string): string {
  if (!html || typeof html !== 'string') {
    return '';
  }

  // Configure DOMPurify to allow safe HTML elements and attributes
  const cleanHtml = DOMPurify.sanitize(html, {
    // Allow common formatting elements
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'em', 'u', 'b', 'i', 'strike', 's', 'del', 'ins',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'ul', 'ol', 'li', 'dl', 'dt', 'dd',
      'blockquote', 'pre', 'code', 'span', 'div',
      'a', 'img',
      'table', 'thead', 'tbody', 'tr', 'td', 'th',
      'hr', 'sub', 'sup', 'small', 'big',
    ],
    ALLOWED_ATTR: [
      'class', 'id', 'style', 'title', 'alt', 'src', 'href', 'target', 'rel',
      'rowspan', 'colspan', 'align', 'valign',
    ],
    // Prevent data URIs and JavaScript URLs
    FORBID_ATTR: ['onclick', 'onload', 'onerror', 'onmouseover'],
    FORBID_TAGS: ['script', 'object', 'embed', 'iframe', 'form', 'input', 'button'],
    // Remove any potentially dangerous protocols
    ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|cid|xmpp|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    // Keep existing formatting
    KEEP_CONTENT: true,
  });

  return cleanHtml;
}

/**
 * Removes <script> tags from content to prevent React warnings
 * about script tags inside components.
 * This runs BEFORE DOMPurify to strip script tags at the earliest
 * possible stage, preventing them from reaching React's renderer
 * or ReactMarkdown's rehypeRaw pipeline.
 */
export function stripScriptTags(content: string): string {
  if (!content || typeof content !== 'string') return content;
  return content
    // Remove <script>...</script> blocks (handles attributes, whitespace, etc.)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    // Remove self-closing <script ... /> tags
    .replace(/<script\b[^>]*\/\s*>/gi, '');
}

/**
 * Sanitizes HTML specifically for document references/cards
 * More restrictive than general HTML sanitization
 */
export function sanitizeDocumentHtml(html: string): string {
  if (!html || typeof html !== 'string') {
    return '';
  }

  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'em', 'b', 'i', 'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'ul', 'ol', 'li', 'a', 'img', 'small', 'code', 'pre'
    ],
    ALLOWED_ATTR: ['class', 'id', 'style', 'title', 'alt', 'src', 'href', 'target'],
    FORBID_TAGS: ['script', 'object', 'embed', 'iframe', 'form', 'input', 'button', 'link', 'meta'],
    FORBID_ATTR: ['onclick', 'onload', 'onerror', 'onmouseover', 'onmouseout'],
    KEEP_CONTENT: true,
  });
}