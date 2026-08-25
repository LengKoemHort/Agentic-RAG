"use client";
import { ChatMessage } from "@/types/message-type";
import Image from "next/image";
import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import MessageActions from "./message-actions";
import FullResponseBox from "./full-response-box";
import ScrollArea from "@/components/ui/scroll-area";
import PDFModal from "@/app/(main)/_document-management/(components)/pdf-modal";
import { viewDocumentDownloadPrivilege } from "@/services/documents/document.service";
import { UserRole } from "@/types/user-type";
import { useUser } from "@/context/UserContext";
import { useRouter } from "next/navigation";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";
import { sanitizeHtml, sanitizeDocumentHtml, stripScriptTags } from "@/lib/sanitize";
import { logger } from "@/lib/logger";

interface ResponseCardProps {
  msg: ChatMessage;
  idx: number;
  isInGrid?: boolean;
  userRole?: UserRole;
}

// Helper function to check if content contains HTML
const isHTMLContent = (content: string): boolean => {
  return content.includes('<table') || content.includes('<ul') || content.includes('<ol') || 
         content.includes('<strong>') || content.includes('<h1') || content.includes('<h2') ||
         content.includes('<p>');
};

const containsRenderedTable = (content: string): boolean => {
  if (!content) return false;
  return /<table[\s>]/i.test(content) || /(?:^|\n)\|.+\|(?:\n|$)/m.test(content);
};

const containsMarkdownSyntax = (content: string): boolean => {
  if (!content) return false;
  return /(?:^|\n)\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+|!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*{2,}[^*\n]+\*{2,}|`[^`\n]+`)/m.test(
    content
  );
};

const shouldRenderAsHtmlOnly = (content: string): boolean => {
  return isHTMLContent(content) && !containsMarkdownSyntax(content);
};

const normalizeListMarkersForDisplay = (text: string): string => {
  if (!text) return text;
  const normalized = text
    .replace(/^(\s*)[-*+]\s+[-*+]\s+/gm, "$1- ")
    .replace(/^(\s*)-\s*\*(\s+)/gm, "$1- ")
    .replace(/^(\s*)[\u2022\u25E6\u25AA](\s+)/gm, "$1- ")
    .replace(/^(\s*)\*\s+/gm, "$1- ")
    .replace(/^(\s*)\*(?!\*)(\S)/gm, "$1- $2")
    .replace(/^(\s*)-\s+/gm, "$1- ");

  const lines = normalized.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const startsMarkdown = /^\s*(?:[-*+]\s+|\d+\.\s+|#{1,6}\s+|>|`{3,}|!?\[|\|)/.test(line);
    if (startsMarkdown || line.trim() === "") {
      out.push(line);
      i += 1;
      continue;
    }

    const prev = out.length > 0 ? out[out.length - 1] : "";
    const canPromote = prev.trim() === "" || /[:៖]\s*$/.test(prev.trim());
    if (!canPromote) {
      out.push(line);
      i += 1;
      continue;
    }

    let j = i;
    const block: string[] = [];
    while (j < lines.length) {
      const cur = lines[j];
      if (
        cur.trim() === "" ||
        /^\s*(?:[-*+]\s+|\d+\.\s+|#{1,6}\s+|>|`{3,}|!?\[|\|)/.test(cur)
      ) {
        break;
      }
      block.push(cur);
      j += 1;
    }

    if (block.length >= 2 && block.length <= 8) {
      out.push(...block.map((b) => `- ${b.trim()}`));
      i = j;
      continue;
    }

    out.push(line);
    i += 1;
  }

  const withBlankLines: string[] = [];
  for (let k = 0; k < out.length; k++) {
    const line = out[k];
    const isListItem = /^\s*(?:-|\d+\.)\s+/.test(line);
    if (isListItem && withBlankLines.length > 0) {
      const prev = withBlankLines[withBlankLines.length - 1];
      const prevIsListItem = /^\s*(?:-|\d+\.)\s+/.test(prev);
      const prevIsBlank = prev.trim() === "";
      if (!prevIsListItem && !prevIsBlank) {
        withBlankLines.push("");
      }
    }
    withBlankLines.push(line);
  }

  return withBlankLines.join("\n");
};

const WORD_DOC_BULLET_TAB = /^([?\uFFFD\u2022\u25E6\u25AA\u25CF\u00B7\u00BB\u2013\u2014\u2043\u204C\u204D\u2219-])\t+(.*)$/;
const WORD_DOC_BULLET_SPACE = /^([\uFFFD\u2022\u25E6\u25AA\u25CF\u00B7\u00BB\u2013\u2014\u2043\u204C\u204D\u2219]) +(.*)$/;

const matchWordDocBullet = (line: string) =>
  line.match(WORD_DOC_BULLET_TAB) || line.match(WORD_DOC_BULLET_SPACE);

const normalizeWordDocBullets = (text: string): string => {
  if (!text) return text;
  const lines = text.split("\n");

  const markerOrder: string[] = [];
  for (const line of lines) {
    const m = matchWordDocBullet(line);
    if (m && !markerOrder.includes(m[1])) markerOrder.push(m[1]);
  }
  if (markerOrder.length === 0) return text;

  const levelOf: Record<string, number> = {};
  markerOrder.forEach((c, idx) => { levelOf[c] = Math.min(idx, 2); });

  const out = lines.map((line) => {
    const m = matchWordDocBullet(line);
    if (!m) return line;
    const indent = "    ".repeat(levelOf[m[1]] ?? 0);
    return `${indent}- ${m[2]}`;
  });

  return out.join("\n");
};

const autoIndentFlatSubLists = (text: string): string => {
  if (!text) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  let indentMode = false;
  const SHORT_ITEM_MAX = 60;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.trim() === "") {
      indentMode = false;
      out.push(line);
      continue;
    }

    const m = line.match(/^-\s+(.*)$/);
    if (!m) {
      indentMode = false;
      out.push(line);
      continue;
    }

    const content = m[1].trim();
    const endsWithColon = /[:៖][\s។៕]*$/.test(content);
    const startsWithBold = /^\*\*/.test(content);
    const isShort = content.length <= SHORT_ITEM_MAX;

    if (indentMode && !startsWithBold && isShort) {
      out.push("    " + line);
      continue;
    }

    out.push(line);
    indentMode = endsWithColon;
  }

  return out.join("\n");
};

const normalizeHeadingMarkers = (text: string): string => {
  if (!text) return text;

  const splitInlineImageBetweenBold = (line: string): string => {
    const trimmed = line.trim();
    const match = trimmed.match(
      /^(\*{2,}[^*\n]+?\*{2,})\s+(!\[[^\]]*\]\([^)]+\))\s+(\*{2,}[^*\n]+?\*{2,})$/
    );
    if (!match) return line;
    return `${match[1]}\n\n${match[2]}\n\n${match[3]}`;
  };

  const normalizeMalformedStrongRuns = (line: string): string => {
    return line.replace(
      /(^|[^\*])\*{4,}([^\n*][^\n]*?[^\n*])\*{4,}(?=[^\*]|$)/g,
      "$1**$2**"
    );
  };

  const promoteStandaloneBoldToHeading = (line: string): string => {
    const trimmed = line.trim();
    const match = trimmed.match(/^\*\*(.+)\*\*$/);
    if (!match) return line;

    const headingText = match[1].trim();
    if (!headingText || headingText.includes("**")) {
      return line;
    }

    return `### ${headingText}`;
  };

  const normalizedLines = text
    .replace(/\*\*\s*\/\s*\*\*/g, "/")
    .replace(/\*\*([^*\n(]+?)[ \t]*\(\*\*/g, "**$1** (")
    .split("\n")
    .map(normalizeMalformedStrongRuns)
    .flatMap((line) => splitInlineImageBetweenBold(line).split("\n"))
    .map(promoteStandaloneBoldToHeading);

  return normalizedLines
    .join("\n")
    .replace(/([^\n])(#{1,6}\s+)/g, "$1\n\n$2")
    .replace(/^\s*#{1,6}\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

const isMarkdownTableLine = (line: string): boolean =>
  /^\s*\|(?:.*\|)+\s*$/.test(line.trimEnd());

const isMarkdownTableSeparator = (line: string): boolean => {
  if (!isMarkdownTableLine(line)) return false;
  const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).filter(Boolean);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
};

const normalizeMarkdownTableHeaders = (text: string): string => {
  if (!text || !text.includes("|")) return text;
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    if (!isMarkdownTableLine(lines[i])) { out.push(lines[i]); i++; continue; }
    const block: string[] = [];
    while (i < lines.length && isMarkdownTableLine(lines[i])) { block.push(lines[i]); i++; }
    if (block.length >= 2 && isMarkdownTableSeparator(block[0]) && !isMarkdownTableSeparator(block[1])) {
      [block[0], block[1]] = [block[1], block[0]];
    }
    out.push(...block);
  }
  return out.join("\n");
};

const normalizeTableCellBullets = (text: string): string => {
  if (!text || !text.includes("|")) return text;
  const lines = text.split("\n");
  const out = lines.map((line) => {
    if (!isMarkdownTableLine(line) || isMarkdownTableSeparator(line)) return line;
    const cells = line.split("|");
    const lastIdx = cells.length - 1;
    const processed = cells.map((cell, idx) => {
      if (idx === 0 || idx === lastIdx) return cell;
      return cell
        .replace(/^(\s*)\*(?!\*)\s+/, "$1• ")
        .replace(/\s+\*(?!\*)\s+/g, "<br />• ")
        .replace(/\s{2,}\*\*/g, "<br />**")
        .replace(/((?:<br \/>)?• )\*\*([^*<]+)\*\*(?=\s*(?:<br|$))/g, "$1$2");
    });
    return processed.join("|");
  });
  return out.join("\n");
};

const stripTableInlineStyles = (html: string): string => {
  if (!html) return html;
  return html.replace(/(<(?:table|thead|tbody|tfoot|tr|th|td)\b[^>]*?)\s+style="[^"]*"/gi, "$1");
};

const normalizeTableCellText = (text: string): string => {
  if (!text) return text;

  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/([0-9០-៩])\s*\n\s*([0-9០-៩])/g, "$1$2")
    .replace(/^\s*\*(?!\*)\s+/, "\n• ")
    .replace(/\s+\*(?!\*)\s+/g, "\n• ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/â€¢/g, "•")
    .replace(/Â /g, " ")
    .replace(/Â/g, "")
    .trimEnd();
};

const renderTableCellChildren = (children: React.ReactNode): React.ReactNode => {
  return React.Children.toArray(children).map((child) => {
    if (typeof child === "string") {
      return normalizeTableCellText(child);
    }

    if (typeof child === "number") {
      return child;
    }

    if (React.isValidElement<{ children?: React.ReactNode }>(child)) {
      return React.cloneElement(child, {
        ...(child.props ?? {}),
        children: renderTableCellChildren(child.props.children),
      });
    }

    return child;
  });
};

const preserveTableCellLineBreaks = (html: string): string => {
  if (!html) return html;

  return html.replace(
    /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi,
    (full: string, tag: string, attrs: string, inner: string) => {
      if (!inner) return full;
      // Keep nested layout markup unchanged.
      if (/<\/?(?:p|div|ul|ol|li|table|tr|td|th|br)\b/i.test(inner)) return full;

      const normalized = normalizeTableCellText(inner);
      if (!normalized.includes("\n")) {
        return `<${tag}${attrs}>${normalized}</${tag}>`;
      }

      const withBreaks = normalized.split("\n").join("<br />");
      return `<${tag}${attrs}>${withBreaks}</${tag}>`;
    }
  );
};

function ResponseCard({
  msg,
  idx,
  isInGrid = true,
  userRole,
}: ResponseCardProps) {
  const { user, hasDownloadPrivilege } = useUser();
  const router = useRouter();

  const [copiedMessage, setCopiedMessage] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  // Removed unused 'selectedPdf' variable
  const [isPDFModalOpen, setIsPDFModalOpen] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const strippedContent = stripScriptTags(msg.content);
  const contentLanguage = getContentLanguage(strippedContent);
  const khmerFontClass = getKhmerFontClass(strippedContent);

  const handleCopyMessage = async (content: string, messageId: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessage(messageId);
      setTimeout(() => setCopiedMessage(null), 2000);
    } catch (err) {
      logger.error('response-card', 'Failed to copy message', err);
    }
  };

  const handleViewPdf = async (
    fileUrl: string,
    fileName: string,
    documentId?: string
  ) => {
    if (documentId) {
      window.open(`/v/${documentId}`, '_blank');
    } else {
      logger.warn('response-card', 'Document ID required for viewing');
      alert("Document ID is required for viewing.");
    }
  };

  const hasRenderedTable = containsRenderedTable(strippedContent);
  const needsTruncation =
    isInGrid &&
    !hasRenderedTable &&
    (strippedContent.split("\n").length > 10 || strippedContent.length > 600);

  const showReferences =
    msg.hasReferences &&
    msg.documentReferences &&
    msg.documentReferences.length > 0 &&
    !strippedContent.includes("No relevant information found") &&
    !strippedContent.includes("áž¯áž€ážŸáž¶ážšáž˜áž·áž“áž˜áž¶áž“áž–áŸážáŸŒáž˜áž¶áž“áž–áž¶áž€áŸ‹áž–áŸáž“áŸ’áž’áž“áž¹áž„áž…áž˜áŸ’áž›áž¾áž™ážŸáŸ†ážŽáž½ážšážšáž”ážŸáŸ‹áž¢áŸ’áž“áž€");

  return (
    <>
      <div className="bg-base-100 flex flex-col h-fit text-base-content dark:text-white rounded-2xl px-4 py-3 shadow-sm hover:shadow-md transition-all duration-200">
        <div className="text-primary font-semibold mb-2 flex-shrink-0">
          Response #{idx + 1}
        </div>

        <div className="text-sm sm:text-base leading-relaxed">
          {needsTruncation ? (
            <div className="relative flex flex-col">
              <ScrollArea
                direction="vertical"
                containerClassName="max-h-[240px]"
                className={`break-words pr-2 transition-all duration-300 ${khmerFontClass}`}
                lang={contentLanguage}
              >
                {shouldRenderAsHtmlOnly(strippedContent) ? (
                  <div className="w-full overflow-x-auto">
                    <div
                      className={`formatted-html-content chat-rich-table-content ${khmerFontClass}`}
                      lang={contentLanguage}
                      dangerouslySetInnerHTML={{
                        __html: sanitizeHtml(
                          preserveTableCellLineBreaks(
                            stripTableInlineStyles(strippedContent.replace(/\*\*\s*\/\s*\*\*/g, "/"))
                          )
                        ),
                      }}
                    />
                  </div>
                ) : (
                  <div className={`markdown-content ${khmerFontClass}`} lang={contentLanguage}>
                    <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} rehypePlugins={[rehypeRaw, [rehypeSanitize, defaultSchema]]} components={{
                      table: ({ children, ...props }) => (
                        <div className="my-3 w-full overflow-x-auto rounded-xl border border-gray-200/60 dark:border-gray-700/60">
                          <table className="w-full border-collapse text-sm" {...props}>{children}</table>
                        </div>
                      ),
                      thead: ({ ...props }) => <thead {...props} />,
                      th: ({ ...props }) => (
                        <th className="bg-primary text-white border-b border-r border-gray-200/30 px-4 py-3 text-left text-sm font-bold last:border-r-0" {...props} />
                      ),
                      td: ({ children, ...props }) => (
                        <td className="border-b border-r border-gray-200/30 px-4 py-3 text-sm leading-6 whitespace-normal last:border-r-0 dark:text-gray-200" {...props}>
                          {renderTableCellChildren(children)}
                        </td>
                      ),
                      tr: ({ ...props }) => <tr className="even:bg-base-200/50" {...props} />,
                      br: () => <br />,
                      h1: ({ node, ...props }) => <h1 {...props} className="text-2xl font-bold mb-3 mt-4" style={{ color: 'var(--primary)' }} />,
                      h2: ({ node, ...props }) => <h2 {...props} className="text-xl font-bold mb-2 mt-3" style={{ color: 'var(--primary)' }} />,
                      h3: ({ node, ...props }) => <h3 {...props} className="text-lg font-semibold mb-2 mt-2" style={{ color: 'var(--primary)' }} />,
                      h4: ({ node, ...props }) => <h4 {...props} className="text-base font-semibold mb-1 mt-2" style={{ color: 'var(--primary)' }} />,
                    }}>{normalizeTableCellBullets(normalizeMarkdownTableHeaders(normalizeHeadingMarkers(autoIndentFlatSubLists(normalizeListMarkersForDisplay(normalizeWordDocBullets(strippedContent))))))}</ReactMarkdown>
                  </div>
                )}
              </ScrollArea>
              <button
                onClick={() => setIsModalOpen(true)}
                className="hover:cursor-pointer text-primary hover:text-primary/80 text-right text-sm font-medium mt-2 transition-colors duration-200 self-start flex-shrink-0"
              >
                See more
              </button>
            </div>
          ) : (
            <div className={`break-words ${khmerFontClass}`} lang={contentLanguage}>
              {shouldRenderAsHtmlOnly(strippedContent) ? (
                <div className="w-full overflow-x-auto">
                  <div
                    className={`formatted-html-content chat-rich-table-content ${khmerFontClass}`}
                    lang={contentLanguage}
                    dangerouslySetInnerHTML={{
                      __html: sanitizeHtml(
                        preserveTableCellLineBreaks(
                          stripTableInlineStyles(strippedContent.replace(/\*\*\s*\/\s*\*\*/g, "/"))
                        )
                      ),
                    }}
                  />
                </div>
              ) : (
                <div className={`markdown-content ${khmerFontClass}`} lang={contentLanguage}>
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} rehypePlugins={[rehypeRaw, [rehypeSanitize, defaultSchema]]} components={{
                    table: ({ children, ...props }) => (
                      <div className="my-3 w-full overflow-x-auto rounded-xl border border-gray-200/60 dark:border-gray-700/60">
                        <table className="w-full border-collapse text-sm" {...props}>{children}</table>
                      </div>
                    ),
                    thead: ({ ...props }) => <thead {...props} />,
                    th: ({ ...props }) => (
                      <th className="bg-primary text-white border-b border-r border-gray-200/30 px-4 py-3 text-left text-sm font-bold last:border-r-0" {...props} />
                    ),
                    td: ({ children, ...props }) => (
                      <td className="border-b border-r border-gray-200/30 px-4 py-3 text-sm leading-6 whitespace-normal last:border-r-0 dark:text-gray-200" {...props}>
                        {renderTableCellChildren(children)}
                      </td>
                    ),
                    tr: ({ ...props }) => <tr className="even:bg-base-200/50" {...props} />,
                    h1: ({ node, ...props }) => <h1 {...props} className="text-2xl font-bold mb-3 mt-4" style={{ color: 'var(--primary)' }} />,
                    h2: ({ node, ...props }) => <h2 {...props} className="text-xl font-bold mb-2 mt-3" style={{ color: 'var(--primary)' }} />,
                    h3: ({ node, ...props }) => <h3 {...props} className="text-lg font-semibold mb-2 mt-2" style={{ color: 'var(--primary)' }} />,
                    h4: ({ node, ...props }) => <h4 {...props} className="text-base font-semibold mb-1 mt-2" style={{ color: 'var(--primary)' }} />,
                  }}>{normalizeTableCellBullets(normalizeMarkdownTableHeaders(normalizeHeadingMarkers(autoIndentFlatSubLists(normalizeListMarkersForDisplay(normalizeWordDocBullets(strippedContent))))))}</ReactMarkdown>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Single document reference (legacy format) */}
        {msg.fileUrl && showReferences && !msg.documentReferences && (
          <div
            className="mt-3 flex items-center gap-2 p-2 pr-3 rounded-2xl border border-base-content/10 hover:border-primary/30 hover:bg-primary/5 transition-all duration-200 cursor-pointer flex-shrink-0"
            onClick={() =>
              handleViewPdf(
                msg.fileUrl!,
                msg.fileName || "PDF Document",
                msg.docId
              )
            }
          >
            <div className="flex-shrink-0">
              <Image
                src="/PDFicon.svg"
                alt="PDF"
                width={40}
                height={40}
                className="w-8 h-8 sm:w-10 sm:h-10 md:w-8 md:h-8 lg:w-10 lg:h-10"
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs sm:text-sm md:text-xs lg:text-sm font-medium truncate hover:text-primary transition-colors">
                {(() => {
                  try {
                    if (!msg.fileName) return "PDF Document";
                    let newFileName = msg.fileName.replace(
                      /_\d+(?=\.pdf$)/,
                      ""
                    );
                    newFileName = newFileName.replace(/\.[^/.]+$/, "");
                    return newFileName || msg.fileName;
                  } catch {
                    return msg.fileName || "PDF Document";
                  }
                })()}
              </p>
            </div>
          </div>
        )}

        {/* Multiple document references (new format) */}
        {msg.documentReferences && msg.documentReferences.length > 0 && (
          <div className="mt-3 space-y-2">
            {msg.documentReferences.map((docRef: any, index) => (
              <div
                key={docRef.doc_id || index}
              >
                {docRef.html_card ? (
                  // Render HTML card if available
                  <div
                    dangerouslySetInnerHTML={{ __html: sanitizeDocumentHtml(docRef.html_card) }}
                    className="cursor-pointer"
                  />
                ) : (
                  // Fallback to old format
                  <div
                    className="flex items-center gap-2 p-2 pr-3 rounded-2xl border border-base-content/10 hover:border-primary/30 hover:bg-primary/5 transition-all duration-200 cursor-pointer flex-shrink-0"
                    onClick={() => handleViewPdf(docRef.file_url, docRef.file_name, docRef.doc_id)}
                  >
                    <div className="flex-shrink-0">
                      <Image
                        src="/PDFicon.svg"
                        alt="PDF"
                        width={40}
                        height={40}
                        className="w-8 h-8 sm:w-10 sm:h-10 md:w-8 md:h-8 lg:w-10 lg:h-10"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs sm:text-sm md:text-xs lg:text-sm font-medium truncate hover:text-primary transition-colors">
                        {docRef.file_name?.replace(/\.[^/.]+$/, "") || "PDF Document"}
                      </p>
                      <p className="text-xs text-base-content/60">
                        {docRef.page_display}
                        {" \u2022 Scores: "}
                        {docRef.scores_str || docRef.max_score?.toFixed(2) || 'N/A'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {msg.published_date?.trim() && (
          <div className="text-primary">
            <span className="text-primary text-sm m-1">
              Published: "
              {msg.published_date
                ? new Date(msg.published_date).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                  })
                : ""}
            </span>
          </div>
        )}

        <div className="flex-shrink-0 mt-3">
          <MessageActions
            msgId={msg.id}
            content={strippedContent}
            copiedMessage={copiedMessage}
            onCopy={handleCopyMessage}
          />
        </div>
      </div>

      {isModalOpen && (
        <FullResponseBox
          msg={msg}
          copiedMessage={copiedMessage}
          onCopy={handleCopyMessage}
          onClose={() => setIsModalOpen(false)}
          userRole={userRole}
        />
      )}

    </>
  );
}

export default ResponseCard;
