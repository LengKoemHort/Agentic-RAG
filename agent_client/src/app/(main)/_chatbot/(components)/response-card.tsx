"use client";
import { ChatMessage } from "@/types/message-type";
import Image from "next/image";
import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import MessageActions from "./message-actions";
import FullResponseBox from "./full-response-box";
import ScrollArea from "@/components/ui/scroll-area";
import PDFModal from "@/app/(main)/_document-management/(components)/pdf-modal";
import { viewDocumentDownloadPrivilege } from "@/services/documents/document.service";
import { UserRole } from "@/types/user-type";
import { useUser } from "@/context/UserContext";
import { useRouter } from "next/navigation";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";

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

const normalizeListMarkersForDisplay = (text: string): string => {
  if (!text) return text;
  return text
    .replace(/^(\s*)-\s*\*(\s+)/gm, "$1- ")
    .replace(/^(\s*)\*(\s+)/gm, "$1- ")
    .replace(/^(\s*)[\u2022\u25E6\u25AA](\s+)/gm, "$1- ")
    .replace(/^(\s*)-(\s+)/gm, "$1- ");
};

const normalizeHeadingMarkers = (text: string): string => {
  if (!text) return text;
  return text.replace(/^\s*\*{2,}\s*(.+?)\s*\*{2,}\s*$/gm, "### $1");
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
  const contentLanguage = getContentLanguage(msg.content);
  const khmerFontClass = getKhmerFontClass(msg.content);

  const handleCopyMessage = async (content: string, messageId: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessage(messageId);
      setTimeout(() => setCopiedMessage(null), 2000);
    } catch (err) {
      console.error("Failed to copy message:", err);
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
      console.warn("Document ID required for viewing");
      alert("Document ID is required for viewing.");
    }
  };

  const needsTruncation =
    isInGrid &&
    (msg.content.split("\n").length > 10 || msg.content.length > 600);

  const showReferences =
    msg.hasReferences &&
    msg.documentReferences &&
    msg.documentReferences.length > 0 &&
    !msg.content.includes("No relevant information found") &&
    !msg.content.includes("áž¯áž€ážŸáž¶ážšáž˜áž·áž“áž˜áž¶áž“áž–áŸážáŸŒáž˜áž¶áž“áž–áž¶áž€áŸ‹áž–áŸáž“áŸ’áž’áž“áž¹áž„áž…áž˜áŸ’áž›áž¾áž™ážŸáŸ†ážŽáž½ážšážšáž”ážŸáŸ‹áž¢áŸ’áž“áž€");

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
                {isHTMLContent(msg.content) ? (
                  <div
                    className={`formatted-html-content ${khmerFontClass}`}
                    lang={contentLanguage}
                    dangerouslySetInnerHTML={{ __html: msg.content }}
                  />
                ) : (
                  <div className={khmerFontClass} lang={contentLanguage}>
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
                      li: ({ children, ...props }) => {
                        const hasBoldContent = React.Children.toArray(children).some(
                          (child) => React.isValidElement(child) && child.type === "strong"
                        );
                        return (
                          <li {...props} className="list-none my-1">
                            <span className="mr-1 inline-block min-w-3 align-middle text-lg font-semibold leading-none text-primary">
                              {hasBoldContent ? "• " : "- "}
                            </span>
                            {children}
                          </li>
                        );
                      },
                      h1: ({ node, ...props }) => <h1 {...props} className="text-2xl font-bold mb-3 mt-4" style={{ color: 'var(--primary)' }} />,
                      h2: ({ node, ...props }) => <h2 {...props} className="text-xl font-bold mb-2 mt-3" style={{ color: 'var(--primary)' }} />,
                      h3: ({ node, ...props }) => <h3 {...props} className="text-lg font-semibold mb-2 mt-2" style={{ color: 'var(--primary)' }} />,
                      h4: ({ node, ...props }) => <h4 {...props} className="text-base font-semibold mb-1 mt-2" style={{ color: 'var(--primary)' }} />,
                    }}>{normalizeHeadingMarkers(normalizeListMarkersForDisplay(msg.content))}</ReactMarkdown>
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
              {isHTMLContent(msg.content) ? (
                <div
                  className={`formatted-html-content ${khmerFontClass}`}
                  lang={contentLanguage}
                  dangerouslySetInnerHTML={{ __html: msg.content }}
                />
              ) : (
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
                  li: ({ children, ...props }) => {
                    const hasBoldContent = React.Children.toArray(children).some(
                      (child) => React.isValidElement(child) && child.type === "strong"
                    );
                    return (
                      <li {...props} className="list-none my-1">
                        <span className="mr-1 inline-block min-w-3 align-middle text-lg font-semibold leading-none text-primary">
                          {hasBoldContent ? "• " : "- "}
                        </span>
                        {children}
                      </li>
                    );
                  },
                  h1: ({ node, ...props }) => <h1 {...props} className="text-2xl font-bold mb-3 mt-4" style={{ color: 'var(--primary)' }} />,
                  h2: ({ node, ...props }) => <h2 {...props} className="text-xl font-bold mb-2 mt-3" style={{ color: 'var(--primary)' }} />,
                  h3: ({ node, ...props }) => <h3 {...props} className="text-lg font-semibold mb-2 mt-2" style={{ color: 'var(--primary)' }} />,
                  h4: ({ node, ...props }) => <h4 {...props} className="text-base font-semibold mb-1 mt-2" style={{ color: 'var(--primary)' }} />,
                }}>{normalizeHeadingMarkers(normalizeListMarkersForDisplay(msg.content))}</ReactMarkdown>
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
                    dangerouslySetInnerHTML={{ __html: docRef.html_card }}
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
                        {docRef.page_display} â€¢ Scores: {docRef.scores_str || docRef.max_score?.toFixed(2) || 'N/A'}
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
            content={msg.content}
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


