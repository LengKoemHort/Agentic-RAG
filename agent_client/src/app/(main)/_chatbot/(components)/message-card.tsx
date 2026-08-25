import { ChatMessage } from "@/types/message-type";
import {
  Bot,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Play,
  Pause,
  Check,
  Pencil,
  X,
  FileText,
  ChevronRight,
  Lightbulb,
  Volume2,
} from "lucide-react";
import Image from "next/image";
import React, { useState, useMemo, useEffect, memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";

import ScrollArea from "@/components/ui/scroll-area";
import { useUser } from "@/context/UserContext";
import { useAudioPlayer, formatAudioTime } from "@/hooks/useAudioPlayer";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";
import { sanitizeHtml, stripScriptTags } from "@/lib/sanitize";
import { submitFeedback } from "@/services/chats/feedback.service";
import { logger } from "@/lib/logger";

interface MessageCardProps {
  message: ChatMessage;
  hasDownloadPrivilege?: boolean;
  onSuggestionClick?: (suggestion: string) => void;
  onEdit?: (newText: string, messageId: string) => void;
  originalQuestion?: string;
  isProcessing?: boolean;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";

function stripDocumentPrefix(text: string): string {
  if (!text) return text;
  
  const regex = /^\s*\(@([^)]+)\)\s*\|\s*(.+)$/;
  const match = text.trim().match(regex);
  return match ? match[2].trim() : text;
}

const resolveMediaUrl = (rawUrl?: string | null): string | null => {
  if (!rawUrl) return null;
  const url = String(rawUrl).trim();
  if (!url) return null;

  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("//")) return `https:${url}`;

  if (url.startsWith("/")) return url;
  const base = API_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "");
  if (!base) return url;

  try {
    return new URL(url, base).toString();
  } catch {
    return url;
  }
};

const decodeHtmlEntities = (text: string): string => {
  const entities: Record<string, string> = {
    "&lt;": "<",
    "&gt;": ">",
    "&amp;": "&",
    "&quot;": '"',
    "&#x27;": "'",
    "&#39;": "'",
    "&excl;": "!",
    "&lsqb;": "[",
    "&rsqb;": "]",
    "&lpar;": "(",
    "&rpar;": ")",
  };
  return text.replace(/&[a-z#]+;/gi, (match) => entities[match] || match);
};

const extractImageSrcFromHtml = (html?: string | null): string | null => {
  if (!html) return null;
  const decodedHtml = decodeHtmlEntities(String(html));
  const match = decodedHtml.match(/<img[^>]+src=["']([^"']+)["']/i);
  return match?.[1] ?? null;
};

const resolveReferenceImageUrl = (docRef: {
  html?: string;
}): string | null => {
  return resolveMediaUrl(extractImageSrcFromHtml(docRef.html));
};

const normalizeHtmlImageSources = (html: string): string => {
  if (!html) return html;

  return html.replace(
    /<img\b([^>]*?)\bsrc=(["'])([^"']+)\2([^>]*)>/gi,
    (_full, before: string, quote: string, src: string, after: string) => {
      const resolvedSrc = resolveMediaUrl(src) ?? src;
      const escapedSrc = resolvedSrc
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
      return `<img${before}src=${quote}${escapedSrc}${quote}${after}>`;
    }
  );
};

function arePropsEqual(prevProps: MessageCardProps, nextProps: MessageCardProps): boolean {
  const prev = prevProps.message;
  const next = nextProps.message;
  
  if (
    prev.id !== next.id ||
    prev.sender !== next.sender ||
    prev.isTyping !== next.isTyping ||
    prev.content !== next.content
  ) {
    return false;
  }
  
  const prevRefs = prev.documentReferences;
  const nextRefs = next.documentReferences;
  if (prevRefs?.length !== nextRefs?.length) return false;
  if (prevRefs && nextRefs) {
    for (let i = 0; i < prevRefs.length; i++) {
      if (prevRefs[i].doc_id !== nextRefs[i].doc_id) return false;
      if (prevRefs[i].html !== nextRefs[i].html) return false;
    }
  }
  
  const prevSuggestions = prev.suggestions;
  const nextSuggestions = next.suggestions;
  if (prevSuggestions?.length !== nextSuggestions?.length) return false;
  if (prevSuggestions && nextSuggestions) {
    for (let i = 0; i < prevSuggestions.length; i++) {
      if (prevSuggestions[i] !== nextSuggestions[i]) return false;
    }
  }

  if (prevProps.isProcessing !== nextProps.isProcessing) return false;

  return true;
}

const AudioWaveform = React.memo(({ progress, sender }: { progress: number; sender: string }) => {
  const waveformHeights = useMemo(() =>
    Array.from({ length: 45 }, () => Math.random() * 0.6 + 0.4),
    []
  );

  return (
    <div className="flex items-center gap-px flex-1">
      {waveformHeights.map((height, i) => {
        const isActive = progress > (i / 45) * 100;
        return (
          <div
            key={i}
            className={`w-1.5 rounded-full ${
              sender === "user"
                ? isActive
                  ? "bg-white"
                  : "bg-white/40"
                : isActive
                  ? "bg-primary"
                  : "bg-gray-300 dark:bg-gray-600"
            }`}
            style={{ height: `${height * 20}px` }}
          />
        );
      })}
    </div>
  );
});

AudioWaveform.displayName = "AudioWaveform";

const normalizeContent = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }

  if (content == null) {
    return "";
  }

  if (typeof content === "number" || typeof content === "boolean") {
    return String(content);
  }

  if (typeof content === "object") {
    const record = content as Record<string, unknown>;
    if (typeof record.text === "string") {
      return record.text;
    }

    try {
      return JSON.stringify(content, null, 2);
    } catch {
      return String(content);
    }
  }

  return String(content);
};

const normalizeListMarkersForDisplay = (text: string): string => {
  if (!text) return text;
  const normalized = text
    .replace(/^(\s*)[-*+]\s+[-*+]\s+/gm, "$1- ")
    .replace(/^(\s*)[\u2022\u25E6\u25AA](\s+)/gm, "$1- ")
    .replace(/^(\s*)-\s*\*(\s+)/gm, "$1- ")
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
    // Convert malformed markers like ****Title**** to **Title**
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

const isMarkdownTableLine = (line: string): boolean => {
  return /^\s*\|(?:.*\|)+\s*$/.test(line.trimEnd());
};

const isMarkdownTableSeparator = (line: string): boolean => {
  if (!isMarkdownTableLine(line)) return false;

  const cells = line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim())
    .filter(Boolean);

  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
};

const parseMarkdownTableCells = (line: string): string[] => {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
};

const normalizeMarkdownTableRow = (cells: string[]): string => {
  return `| ${cells.map((cell) => cell.trim()).join(" | ")} |`;
};

const countMeaningfulTableCells = (cells: string[]): number => {
  return cells.filter((cell) => cell.replace(/\*/g, "").trim().length > 0).length;
};

const repairMalformedTableBlock = (tableBlock: string[]): string[] => {
  if (tableBlock.length < 3 || !isMarkdownTableSeparator(tableBlock[1])) {
    return tableBlock;
  }

  const firstRowCells = parseMarkdownTableCells(tableBlock[0]);
  const promotedHeaderCells = parseMarkdownTableCells(tableBlock[2]);
  const firstRowNonEmpty = countMeaningfulTableCells(firstRowCells);
  const promotedHeaderNonEmpty = countMeaningfulTableCells(promotedHeaderCells);

  // Some extracted DOCX tables include a merged title row first, then separator,
  // then the actual header row. Promote the actual header for cleaner rendering.
  const looksLikeMergedTitleRow =
    firstRowNonEmpty <= 1 &&
    promotedHeaderNonEmpty >= 2 &&
    !isMarkdownTableSeparator(tableBlock[2]);

  if (!looksLikeMergedTitleRow) {
    return tableBlock;
  }

  const titleText = firstRowCells.find((cell) => cell.replace(/\*/g, "").trim())?.trim() || "";
  const headerRow = normalizeMarkdownTableRow(promotedHeaderCells);
  const separatorRow = normalizeMarkdownTableRow(promotedHeaderCells.map(() => "---"));
  const remainingRows = tableBlock.slice(3);

  const repairedTable = [headerRow, separatorRow, ...remainingRows];
  if (!titleText) {
    return repairedTable;
  }

  return [titleText, "", ...repairedTable];
};

const normalizeMarkdownTableHeaders = (text: string): string => {
  if (!text || !text.includes("|")) return text;

  const lines = text.split("\n");
  const normalizedLines: string[] = [];

  for (let index = 0; index < lines.length;) {
    if (!isMarkdownTableLine(lines[index])) {
      normalizedLines.push(lines[index]);
      index += 1;
      continue;
    }

    const tableBlock: string[] = [];
    while (index < lines.length && isMarkdownTableLine(lines[index])) {
      tableBlock.push(lines[index]);
      index += 1;
    }

    if (
      tableBlock.length >= 2 &&
      isMarkdownTableSeparator(tableBlock[0]) &&
      !isMarkdownTableSeparator(tableBlock[1])
    ) {
      [tableBlock[0], tableBlock[1]] = [tableBlock[1], tableBlock[0]];
    }

    normalizedLines.push(...repairMalformedTableBlock(tableBlock));
  }

  return normalizedLines.join("\n");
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

const extractNodeText = (node: React.ReactNode): string => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");

  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }

  return "";
};

const getTableRows = (children: React.ReactNode): React.ReactElement[] => {
  const bodyRows: React.ReactElement[] = [];
  const fallbackRows: React.ReactElement[] = [];

  React.Children.forEach(children, (section) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(section)) return;

    const rows = React.Children.toArray(section.props.children).filter((row): row is React.ReactElement => React.isValidElement(row));

    if (section.type === "tbody") {
      bodyRows.push(...rows);
    } else {
      fallbackRows.push(...rows);
    }
  });

  return bodyRows.length > 0 ? bodyRows : fallbackRows;
};

const hasCompactFirstColumn = (children: React.ReactNode): boolean => {
  const firstColumnValues = getTableRows(children)
    .map((row) => {
      const cells = React.Children.toArray((row.props as { children?: React.ReactNode }).children);
      return extractNodeText(cells[0] ?? "").replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);

  if (firstColumnValues.length === 0) return false;

  const compactValueCount = firstColumnValues.filter(
    (value) => /^[\d.\-\sIVXivx១២៣៤៥៦៧៨៩០]+$/.test(value) || value.length <= 8
  ).length;

  return compactValueCount / firstColumnValues.length >= 0.75;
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

const stripTableInlineStyles = (html: string): string => {
  if (!html) return html;
  return html.replace(/(<(?:table|thead|tbody|tfoot|tr|th|td)\b[^>]*?)\s+style="[^"]*"/gi, "$1");
};

const preserveTableCellLineBreaks = (html: string): string => {
  if (!html) return html;

  return html.replace(
    /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi,
    (full: string, tag: string, attrs: string, inner: string) => {
      if (!inner) return full;
      // If the cell already contains block/html layout tags, keep it unchanged.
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

const containsRenderedTable = (text: string): boolean => {
  if (!text) return false;
  const decodedText = decodeHtmlEntities(text);
  return /<table[\s>]/i.test(decodedText) || /(?:^|\n)\|.+\|(?:\n|$)/m.test(decodedText);
};

const containsMarkdownSyntax = (text: string): boolean => {
  if (!text) return false;
  return /(?:^|\n)\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+|!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*{2,}[^*\n]+\*{2,}|`[^`\n]+`)/m.test(
    text
  );
};

const processContent = (content: unknown) => {
  const safeContent = normalizeContent(content);
  const decodedContent = decodeHtmlEntities(safeContent);
  const noScriptContent = stripScriptTags(decodedContent);
  const listNormalizedContent = autoIndentFlatSubLists(
    normalizeListMarkersForDisplay(
      normalizeWordDocBullets(noScriptContent.replace(/\*\*\s*\/\s*\*\*/g, "/"))
    )
  );
  const contentLanguage = getContentLanguage(noScriptContent);
  const khmerFontClass = getKhmerFontClass(noScriptContent);

  const containsHtmlTable = /<table[\s>]/i.test(listNormalizedContent);
  const containsHtmlList = /<[uo]l[\s>]/i.test(listNormalizedContent);
  const containsHtmlImage = /<img[\s>]/i.test(listNormalizedContent);
  const containsHtmlTags = containsHtmlTable || containsHtmlList || containsHtmlImage;
  const shouldRenderAsRawHtml = containsHtmlTags && !containsMarkdownSyntax(listNormalizedContent);

  if (shouldRenderAsRawHtml) {
    const htmlContent = preserveTableCellLineBreaks(
      stripTableInlineStyles(normalizeHtmlImageSources(listNormalizedContent))
    );

    return (
      <div className="chat-table-shell my-4 w-full max-w-full overflow-x-auto overflow-y-hidden rounded-2xl border border-gray-200/60 shadow-lg backdrop-blur-sm dark:border-gray-700/60">
        <div
          lang={contentLanguage}
          className={`formatted-html-content chat-rich-table-content ${khmerFontClass}`}
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(htmlContent) }}
        />
      </div>
    );
  }

  const skipHeadingNormalization = /(?:^|\n)\|.+\|(?:\n|$)/m.test(noScriptContent);
  const headingNormalizedContent = skipHeadingNormalization
    ? listNormalizedContent
    : normalizeHeadingMarkers(listNormalizedContent);
  const normalizedContent = normalizeTableCellBullets(normalizeMarkdownTableHeaders(headingNormalizedContent));

  return (
    <div className={`markdown-content ${khmerFontClass}`} lang={contentLanguage}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, defaultSchema]]}
        components={{
          h1: ({ ...props }) => (
            <h1 {...props} className="text-primary text-xl font-bold leading-tight mt-4 mb-2" />
          ),
          h2: ({ ...props }) => (
            <h2 {...props} className="text-primary text-lg font-bold leading-tight mt-4 mb-2" />
          ),
          h3: ({ ...props }) => (
            <h3 {...props} className="text-primary text-base font-bold leading-tight mt-3 mb-2" />
          ),
          h4: ({ ...props }) => (
            <h4 {...props} className="text-primary text-sm font-bold leading-tight mt-3 mb-2" />
          ),
          h5: ({ ...props }) => (
            <h5 {...props} className="text-primary text-sm font-semibold leading-tight mt-3 mb-1.5" />
          ),
          h6: ({ ...props }) => (
            <h6 {...props} className="text-primary text-sm font-semibold leading-tight mt-2.5 mb-1.5" />
          ),
          a: ({ ...props }) => (
            <a
              {...props}
              className="text-primary hover:underline cursor-pointer transition-colors duration-200"
              target={props.href?.startsWith('http') ? '_blank' : undefined}
              rel={props.href?.startsWith('http') ? 'noopener noreferrer' : undefined}
            />
          ),
          img: ({ src, alt, ...props }) => {
            const resolvedSrc = resolveMediaUrl(src);
            if (!resolvedSrc) return null;
            // next/image needs known width/height or a fixed-size `fill` parent; these are
            // arbitrary images embedded in markdown/LLM output with unknown dimensions, sized
            // by their own natural aspect ratio (max-w-full h-auto) — not a fit for next/image.
            // eslint-disable-next-line @next/next/no-img-element
            return <img src={resolvedSrc} alt={alt || ''} {...props} className="max-w-full h-auto rounded-lg shadow-sm" />;
          },
          p: ({ ...props }) => <p {...props} className="mb-3 last:mb-0 leading-relaxed" />,
          table: ({ children, ...props }) => {
            const layoutClass = hasCompactFirstColumn(children)
              ? "chat-response-table--compact-first-column"
              : "chat-response-table--wide-first-column";

            return (
              <div className="chat-table-shell my-2 w-full overflow-x-auto overflow-y-hidden rounded-lg border border-gray-200/60 shadow-sm backdrop-blur-sm dark:border-gray-700/60">
                <table className={`chat-response-table ${layoutClass} w-full border-collapse`} {...props}>
                  {children}
                </table>
              </div>
            );
          },
          thead: ({ ...props }) => <thead {...props} />,
          th: ({ ...props }) => (
            <th className="chat-table-head-cell align-top border-b border-primary/40 bg-primary text-primary-content text-left font-bold" {...props} />
          ),
          td: ({ children, ...props }) => (
            <td className="chat-table-body-cell align-top border-b whitespace-normal dark:text-gray-200" {...props}>
              {renderTableCellChildren(children)}
            </td>
          ),
          tr: ({ ...props }) => <tr className="chat-table-row" {...props} />,
          br: () => <br />,
          input: ({ children: _children, dangerouslySetInnerHTML: _dangerouslySetInnerHTML, className, ...props }) => (
            <input
              {...props}
              className={["mr-2 align-middle", className].filter(Boolean).join(" ")}
              readOnly={props.type === "checkbox" ? true : props.readOnly}
            />
          ),
          li: ({ children, ...props }) => {
            return (
              <li {...props} className="mb-1.5 leading-relaxed">
                {children}
              </li>
            );
          },
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
};

function MessageCard({ message, hasDownloadPrivilege, onSuggestionClick, onEdit, originalQuestion, isProcessing = false }: MessageCardProps) {
  const { user } = useUser();
  const [copiedMessage, setCopiedMessage] = useState<string | null>(null);
  const [thumbsUpClicked, setThumbsUpClicked] = useState<string | null>(null);
  const [thumbsDownClicked, setThumbsDownClicked] = useState<string | null>(null);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [displayedText, setDisplayedText] = useState("");
  const [isVisible, setIsVisible] = useState(false);
  const [hoveredDoc, setHoveredDoc] = useState<string | null>(null);

  useEffect(() => {
    setIsVisible(true);
  }, []);

  const isTempMessageId = (id: string) => !id || id.startsWith("bot-streaming") || id.startsWith("bot-typing");

  useEffect(() => {
    if (isTempMessageId(message.id)) return; // don't load feedback for temp IDs
    const stored = localStorage.getItem("message_feedback");
    if (stored) {
      try {
        const feedbackState = JSON.parse(stored);

        // Clean up any stale temp-ID keys that shouldn't have been saved
        const staleKeys = Object.keys(feedbackState).filter(isTempMessageId);
        if (staleKeys.length > 0) {
          staleKeys.forEach((k) => delete feedbackState[k]);
          localStorage.setItem("message_feedback", JSON.stringify(feedbackState));
        }

        if (feedbackState[message.id]) {
          if (feedbackState[message.id].type === "up") {
            setThumbsUpClicked(message.id);
          } else if (feedbackState[message.id].type === "down") {
            setThumbsDownClicked(message.id);
          }
        }
      } catch (e) {
        logger.error('message-card', 'Error loading feedback state', e);
      }
    }
  }, [message.id]);

  const saveFeedbackState = (type: "up" | "down" | null) => {
    if (isTempMessageId(message.id)) return; // never persist temp IDs
    const stored = localStorage.getItem("message_feedback");
    const feedbackState = stored ? JSON.parse(stored) : {};
    
    if (type === null) {
      delete feedbackState[message.id];
    } else {
      feedbackState[message.id] = { type };
    }
    
    localStorage.setItem("message_feedback", JSON.stringify(feedbackState));
  };

  const { isPlaying, currentTime, duration, progress, togglePlayback } = useAudioPlayer({
    onError: () => {
      setToast({ message: "Failed to play audio. Please try again.", type: "error" });
      setTimeout(() => setToast(null), 3000);
    },
  });

  const parsedAnswerData = useMemo(() => {
    if (message.answer) {
      try {
        const parsed = JSON.parse(message.answer);
        if (parsed && parsed.answers && parsed.answers.length > 0) {
          return parsed.answers[0];
        }
      } catch (error) {
        // Not a JSON message
      }
    }
    return null;
  }, [message.answer]);

  const backendResponseData = useMemo(() => {
    if (message.answer) {
      try {
        const parsed = JSON.parse(message.answer);
        if (parsed && parsed.success && parsed.answers && parsed.answers.length > 0) {
          return parsed;
        }
      } catch (error) {
        // Not a JSON message
      }
    }
    return null;
  }, [message.answer]);

  useEffect(() => {
    if (message.sender === "bot") {
      let textToDisplay = "";
      
      if (message.content) {
        textToDisplay = message.content;
      } else if (backendResponseData && backendResponseData.answers && backendResponseData.answers.length > 0) {
        textToDisplay = backendResponseData.answers[0].text || "";
      } else if (parsedAnswerData?.text) {
        textToDisplay = parsedAnswerData.text;
      }
      
      setDisplayedText(textToDisplay);
    } else if (message.sender === "user") {
      const textToDisplay = stripDocumentPrefix(message.content || parsedAnswerData?.text || "");
      setDisplayedText(textToDisplay);
    }
  }, [message.sender, message.content, backendResponseData, parsedAnswerData]);

  const handleCopyMessage = async (content: string, messageId: string) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(content);
        setCopiedMessage(messageId);
        setTimeout(() => setCopiedMessage(null), 2000);
      } catch (err) {
        showToast("Failed to copy message. Please copy manually.", "error");
      }
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = content;
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      try {
        document.execCommand('copy');
        setCopiedMessage(messageId);
        setTimeout(() => setCopiedMessage(null), 2000);
      } catch (err) {
        showToast("Copy to clipboard is not supported in this browser.", "error");
      } finally {
        document.body.removeChild(textArea);
      }
    }
  };

  const handleViewPdf = (documentId?: string) => {
    if (documentId) {
      window.open(`/v/${documentId}`, '_blank');
    } else {
      showToast("Document ID is required for viewing.", "error");
    }
  };

  const handleAudioToggle = () => {
    let audioSrc: string | Blob;
    if (message.voiceUrl) {
      audioSrc = message.voiceUrl;
    } else if (message.voiceBlob) {
      audioSrc = message.voiceBlob;
    } else {
      return;
    }

    togglePlayback(audioSrc);
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleFeedbackSubmit = async () => {
    if (!feedbackText.trim()) {
      showToast("Please provide your feedback", "error");
      return;
    }

    submitFeedback({
      message_id: message.id,
      rating: -1,
      feedback_text: feedbackText,
      question: originalQuestion || message.content || "",
      answer: displayedText,
    });

    setFeedbackText("");
    setShowFeedbackForm(false);
    setThumbsDownClicked(message.id);
    showToast("Thank you for your feedback!");
  };

  const getDisplayDuration = () => {
    const audioDuration = duration > 0 ? duration : (message.voiceDuration || 0);
    return isPlaying && audioDuration > 0
      ? formatAudioTime(audioDuration - currentTime)
      : formatAudioTime(audioDuration);
  };

  const isBotMessage = message.sender === "bot";
  const hasRenderedTable = isBotMessage && containsRenderedTable(displayedText);
  const displayLanguage = getContentLanguage(displayedText);
  const displayFontClass = getKhmerFontClass(displayedText);
  const hasNoInfoMessage = /no relevant information found|information not found in indexed documents/i.test(
    displayedText
  );

  return (
    <div 
      className={`group/message mb-4 w-full transition-all duration-500 ease-out sm:mb-5 ${
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      }`}
    >
      <div
        className={`flex w-full items-start gap-2.5 py-1 sm:gap-3 sm:py-1.5
              ${isBotMessage ? "flex-row" : "flex-row-reverse"
          }`}
      >
        {isBotMessage && (
          <div className="mt-1 flex-shrink-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/12 text-primary sm:h-8 sm:w-8">
              <Bot className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </div>
          </div>
        )}

        {message.sender === "user" && !message.isVoice && (
          <div className="mr-1 flex flex-shrink-0 flex-col gap-1 opacity-0 transition-opacity duration-200 group-hover/message:opacity-100 sm:mr-2">
            <button
              onClick={() => {
                if (isProcessing) return;
                if (onEdit && message.content) {
                  onEdit(message.content, message.id);
                }
              }}
              disabled={isProcessing}
              className="rounded-lg border border-gray-200/50 bg-white/80 p-1.5 text-gray-500 shadow-md backdrop-blur-sm transition-all duration-200 hover:scale-110 hover:bg-white hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 disabled:hover:bg-white/80 disabled:hover:text-gray-500 dark:border-gray-700/50 dark:bg-gray-800/80 dark:text-gray-400 dark:hover:bg-gray-700"
              title={isProcessing ? "Wait for the current response to finish" : "Edit message"}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => handleCopyMessage(message.content, message.id)}
              className={`rounded-lg border border-gray-200/50 bg-white/80 p-1.5 shadow-md backdrop-blur-sm transition-all duration-200 hover:scale-110 dark:border-gray-700/50 dark:bg-gray-800/80 ${
                copiedMessage === message.id 
                  ? "text-green-500 bg-green-50 dark:bg-green-900/20" 
                  : "text-gray-500 dark:text-gray-400 hover:text-primary"
              }`}
              title="Copy message"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          className={`flex min-w-0 flex-col ${
            isBotMessage
              ? "w-full max-w-full"
              : message.isVoice
                ? "w-full max-w-[86%] sm:max-w-[76%]"
                : "w-fit max-w-[86%] sm:max-w-[76%]"
          }`}
        >
          <div
            className={`relative overflow-hidden transition-all duration-300 ${
              isBotMessage
                ? message.isVoice
                  ? "rounded-[1.25rem] border border-border/70 bg-base-100 shadow-[0_8px_18px_rgba(15,23,42,0.05)]"
                  : "bg-transparent"
                : message.isVoice
                  ? "rounded-[1.25rem] bg-primary text-white shadow-[0_10px_20px_rgba(165,60,111,0.24)]"
                  : "rounded-[1.25rem] border border-primary/70 bg-primary text-primary-foreground shadow-[0_10px_20px_rgba(165,60,111,0.18)]"
            }`}
          >
            <div className={`relative ${
              isBotMessage && !message.isVoice
                ? "px-0 py-0.5"
                : message.sender === "user" && !message.isVoice
                  ? "px-3 py-2.5 sm:px-3.5 sm:py-3"
                  : "p-3 sm:p-4"
            }`}>
              {message.isVoice && (message.voiceBlob || message.voiceUrl) ? (
                <div className="flex min-w-[180px] w-full flex-col gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <button 
                      onClick={handleAudioToggle} 
                      className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl transition-all duration-200 ${
                        message.sender === "user"
                          ? "bg-white/20 hover:bg-white/30"
                          : "bg-base-200 hover:bg-base-300"
                      }`}
                      title={isPlaying ? "Pause" : "Play"}
                    >
                      {isPlaying ? (
                        <Pause className={`h-5 w-5 ${message.sender === "user" ? "text-white" : "text-foreground"}`} />
                      ) : (
                        <Play className={`ml-0.5 h-5 w-5 ${message.sender === "user" ? "text-white" : "text-foreground"}`} />
                      )}
                    </button>

                    <AudioWaveform progress={progress} sender={message.sender} />
                  </div>

                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <Volume2 className={`h-3.5 w-3.5 ${message.sender === "user" ? "text-foreground/60" : "text-white/60"}`} />
                      <span className={`text-xs font-medium ${message.sender === "user" ? "text-foreground/65" : "text-white/70"}`}>
                        {getDisplayDuration()}
                      </span>
                    </div>
                    {message.sender === "user" && (
                      <span className="text-xs text-foreground/55">
                        {message.timestamp}
                      </span>
                    )}
                  </div>
                </div>
              ) : !displayedText.trim() && !message.documentReferences ? (
                <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400">
                  <div className="flex gap-1">
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-pulse"
                      style={{ animationDuration: "1.1s", animationDelay: "0s" }}
                    />
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-pulse"
                      style={{ animationDuration: "1.1s", animationDelay: "0.2s" }}
                    />
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-pulse"
                      style={{ animationDuration: "1.1s", animationDelay: "0.4s" }}
                    />
                  </div>
                  <span className="text-sm">
                    {message.sender === "user" ? "Sending..." : "Thinking..."}
                  </span>
                </div>
              ) : (
                <div
                  lang={displayLanguage}
                  className={`chat-reading-surface font-sans ${displayFontClass} ${
                    isBotMessage 
                      ? "text-gray-800 dark:text-gray-100" 
                      : "text-primary-foreground"
                  }`}
                >
                  {isBotMessage ? (
                    <div className={`${hasRenderedTable ? "w-full" : "w-full max-w-[56rem]"} text-sm leading-6 sm:text-[15px]`}>
                      {processContent(displayedText)}
                    </div>
                  ) : (
                    <div className="text-sm leading-5 sm:text-[15px] sm:leading-[1.4]">
                      <div className={`font-sans text-primary-foreground ${displayFontClass}`} lang={displayLanguage}>
                        {displayedText}
                      </div>
                    </div>
                  )}
                  {message.isTyping && (
                    <span className="inline-flex items-center gap-1 ml-2">
                      <span
                        className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-pulse"
                        style={{ animationDuration: "1.1s", animationDelay: "0s" }}
                      />
                      <span
                        className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-pulse"
                        style={{ animationDuration: "1.1s", animationDelay: "0.2s" }}
                      />
                    </span>
                  )}
                </div>
              )}

              {message.sender === "user" && !message.isVoice && (
                <div className="mt-1 flex items-center justify-end gap-1 border-t border-white/20 pt-1">
                  <span className="text-[10px] text-primary-foreground/70 sm:text-[11px]">
                    {message.timestamp}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Document References */}
      {isBotMessage &&
       (message.hasReferences || (message.documentReferences && message.documentReferences.length > 0)) &&
       !hasNoInfoMessage && (
        <div className="mt-3 ml-9 sm:ml-11">
          <div className="mb-2.5 flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary" />
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">Source Documents</span>
            <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
          </div>
          
          {!message.documentReferences && message.docId && (
            <div
              className="group/doc cursor-pointer rounded-xl border border-border/70 bg-base-100 p-3 shadow-sm transition hover:shadow-md"
              onClick={() => handleViewPdf(message.docId)}
              onMouseEnter={() => setHoveredDoc(message.docId!)}
              onMouseLeave={() => setHoveredDoc(null)}
            >
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-red-50 p-2.5 dark:bg-red-900/20">
                  <Image
                    src="/PDFicon.svg"
                    alt="PDF"
                    width={24}
                    height={24}
                    className="h-6 w-6"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 dark:text-gray-100 group-hover/doc:text-primary truncate">
                    {backendResponseData?.answers?.[0]?.file_name || parsedAnswerData?.title || message.fileName?.replace(/\.[^/.]+$/, "") || "Document"}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-1">
                    <span className="inline-flex items-center gap-1 text-primary font-medium">
                      <ChevronRight className="w-3 h-3" />
                      Click to view
                    </span>
                  </p>
                </div>
                <ChevronRight className="w-5 h-5 text-primary/60 group-hover/doc:text-primary" />
              </div>
            </div>
          )}

          {message.documentReferences && message.documentReferences.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {message.documentReferences.map((docRef, index) => {
                const previewImageUrl = resolveReferenceImageUrl(docRef);
                return (
                  <div
                    key={docRef.doc_id || index}
                    className="group/doc cursor-pointer rounded-xl border border-border/70 bg-base-100 p-3 shadow-sm transition hover:shadow-md"
                    onClick={() => handleViewPdf(docRef.doc_id)}
                    onMouseEnter={() => setHoveredDoc(docRef.doc_id || null)}
                    onMouseLeave={() => setHoveredDoc(null)}
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-900/20">
                        <Image
                          src="/PDFicon.svg"
                          alt="PDF"
                          width={24}
                          height={24}
                          className="w-5 h-5"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-gray-900 dark:text-gray-100 group-hover/doc:text-primary transition-colors truncate">
                          {docRef.file_name?.replace(/\.[^/.]+$/, "") || "Document"}
                        </p>
                        <div className="flex items-center gap-2 mt-1.5">
                          {docRef.page_display && (
                            <span className="text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                              {docRef.page_display}
                            </span>
                          )}
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            Score: <span className="font-semibold">{docRef.scores_str || docRef.max_score?.toFixed(2) || 'N/A'}</span>
                          </span>
                        </div>
                      </div>
                      <ChevronRight className={`w-5 h-5 text-primary/60 group-hover/doc:text-primary group-hover/doc:translate-x-1 transition-all duration-300 ${hoveredDoc === docRef.doc_id ? 'translate-x-1' : ''}`} />
                    </div>
                    {previewImageUrl && (
                      <div className="relative mt-2 h-36 overflow-hidden rounded-lg border border-border/60 bg-base-200/40">
                        <Image
                          src={previewImageUrl}
                          alt={`${docRef.file_name || "Document"} image preview`}
                          fill
                          unoptimized
                          className="object-contain bg-white"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {message.published_date?.trim() && (
            <div className="mt-3 flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
              <span className="w-1.5 h-1.5 bg-gray-400 rounded-full" />
              <span>Published: {new Date(message.published_date).toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              })}</span>
            </div>
          )}
        </div>
      )}

      {/* Follow-up Suggestions */}
      {isBotMessage && message.suggestions && message.suggestions.length > 0 && (
        <div className="mt-3 ml-9 sm:ml-11">
          <div className="mb-2.5 flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-primary" />
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">Suggested Questions</span>
          </div>
          <div className="space-y-1.5">
            {message.suggestions.map((suggestion, index) => (
              <div
                key={index}
                lang={getContentLanguage(suggestion)}
                role="button"
                aria-disabled={isProcessing}
                title={isProcessing ? "Wait for the current response to finish" : undefined}
                className={`rounded-lg px-3 py-2 text-sm transition-colors ${getKhmerFontClass(suggestion)} ${
                  isProcessing
                    ? "cursor-not-allowed bg-primary/5 text-primary/40 dark:bg-primary/10 dark:text-white/40"
                    : "cursor-pointer bg-primary/5 text-primary hover:bg-primary/10 dark:bg-primary/10 dark:text-white dark:hover:bg-primary/20 dark:hover:text-white"
                }`}
                onClick={() => {
                  if (isProcessing) return;
                  if (onSuggestionClick) onSuggestionClick(suggestion);
                }}
              >
                {suggestion}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Buttons */}
      {isBotMessage && !message.isTyping && (
        <div className={`mt-3 ml-9 transition-all duration-500 delay-300 sm:ml-11 ${isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}`}>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-border/70 bg-base-100 p-1 shadow-sm">
              <button
                onClick={() => handleCopyMessage(displayedText, message.id)}
                className={`rounded-lg p-2 transition-all duration-200 hover:scale-110 ${
                  copiedMessage === message.id 
                    ? "bg-green-100 dark:bg-green-900/30 text-green-600" 
                    : "text-gray-500 dark:text-gray-400 hover:text-primary hover:bg-primary/10"
                }`}
                title="Copy message"
              >
                {copiedMessage === message.id ? (
                  <Check className="w-4 h-4 sm:w-5 sm:h-5" />
                ) : (
                  <Copy className="w-4 h-4 sm:w-5 sm:h-5" />
                )}
              </button>

              <div className="w-px h-6 bg-gray-200 dark:bg-gray-700 mx-1" />

              <button
                onClick={() => {
                  setThumbsUpClicked(message.id);
                  setThumbsDownClicked(null);
                  setShowFeedbackForm(false);
                  saveFeedbackState("up");
                  showToast("Thanks for the feedback!");
                  submitFeedback({
                    message_id: message.id,
                    rating: 1,
                    question: originalQuestion || message.content || "",
                    answer: displayedText,
                  });
                }}
                className={`rounded-lg p-2 transition-all duration-200 hover:scale-110 ${
                  thumbsUpClicked === message.id
                    ? "bg-green-100 dark:bg-green-900/30 text-green-600"
                    : "text-gray-500 dark:text-gray-400 hover:text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20"
                }`}
                title="Good response"
              >
                <ThumbsUp className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <button
                onClick={() => {
                  if (thumbsDownClicked === message.id) {
                    setShowFeedbackForm(!showFeedbackForm);
                  } else {
                    setThumbsDownClicked(message.id);
                    setThumbsUpClicked(null);
                    setShowFeedbackForm(true);
                    saveFeedbackState("down");
                  }
                }}
                className={`rounded-lg p-2 transition-all duration-200 hover:scale-110 ${
                  thumbsDownClicked === message.id
                    ? "bg-red-100 dark:bg-red-900/30 text-red-600"
                    : "text-gray-500 dark:text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                }`}
                title="Poor response"
              >
                <ThumbsDown className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>

            {copiedMessage === message.id && (
              <span className="text-xs sm:text-sm text-green-600 dark:text-green-400 font-medium">
                Copied!
              </span>
            )}
          </div>

          {showFeedbackForm && (
            <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3.5 shadow-lg dark:border-gray-700 dark:bg-gray-800">
              <p className="mb-2 text-xs font-medium text-gray-600 dark:text-gray-400">What was wrong with this response?</p>
              <textarea
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="Tell us how we can improve..."
                className="w-full resize-none rounded-xl border border-gray-200 bg-white/50 px-3 py-2.5 text-sm text-gray-900 transition-all duration-200 placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/50 dark:border-gray-600 dark:bg-gray-900/50 dark:text-gray-100 dark:placeholder:text-gray-500"
                rows={3}
              />
              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => {
                    setShowFeedbackForm(false);
                    setThumbsDownClicked(null);
                    saveFeedbackState(null);
                  }}
                  className="px-4 py-2 text-sm text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-all duration-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleFeedbackSubmit}
                  className="px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-all duration-200"
                >
                  Submit
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50">
          <div className={`flex items-center gap-2.5 rounded-xl px-4 py-3 shadow-lg ${
            toast.type === 'success' 
              ? 'bg-green-500 text-white' 
              : 'bg-red-500 text-white'
          }`}>
            {toast.type === 'success' ? (
              <Check className="w-5 h-5" />
            ) : (
              <X className="w-5 h-5" />
            )}
            <span className="text-sm font-medium">{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(MessageCard, arePropsEqual);
