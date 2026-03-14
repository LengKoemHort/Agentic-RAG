"use client";
import React, { useState } from "react";
import { ChatMessage } from "@/types/message-type";
import { X } from "lucide-react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import MessageActions from "./message-actions";
import ScrollArea from "@/components/ui/scroll-area";
import { viewDocumentDownloadPrivilege } from "@/services/documents/document.service";
import { useUser } from "@/context/UserContext";
import { UserRole } from "@/types/user-type";
import PDFModal from "@/app/(main)/_document-management/(components)/pdf-modal";
import { useRouter } from "next/navigation";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";

interface FullResponseModalProps {
  msg: ChatMessage;
  copiedMessage: string | null;
  onCopy: (content: string, messageId: string) => void;
  onClose: () => void;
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

export default function FullResponseBox({
  msg,
  copiedMessage,
  onCopy,
  onClose,
}: FullResponseModalProps) {
  const { user, hasDownloadPrivilege } = useUser();
  const router = useRouter();

  // PDF Modal states
  const [isPDFModalOpen, setIsPDFModalOpen] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const contentLanguage = getContentLanguage(msg.content);
  const khmerFontClass = getKhmerFontClass(msg.content);

  const handleViewPdf = async (
    url: string,
    name: string,
    documentId?: string
  ) => {
    if (documentId) {
      window.open(`/v/${documentId}`, '_blank');
    } else {
      alert("Document ID is required for viewing.");
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bg-base-100 rounded-xl shadow-lg w-full max-w-2xl max-h-[80vh] flex flex-col">
          {/* Header */}
          <div className="flex justify-between items-center border-b border-base-content/30 px-4 py-2">
            <h2 className="text-lg md:text-xl font-semibold text-primary">
              Full Response
            </h2>
            <button
              onClick={onClose}
              className="text-gray-600 hover:text-gray-900"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {/* Content */}
          <ScrollArea
            direction="vertical"
            containerClassName="flex-1"
            className={`p-4 text-sm md:text-lg ${khmerFontClass}`}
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
            {msg.published_date?.trim() && (
              <div className="text-primary">
                <span className="text-primary text-sm m-1">
                  Published:{" "}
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

            {/* Single document reference (legacy format) */}
            {msg.fileUrl &&
             msg.hasReferences &&
             !msg.content.includes("No relevant information found") &&
             !msg.content.includes("áž¯áž€ážŸáž¶ážšáž˜áž·áž“áž˜áž¶áž“áž–áŸážáŸŒáž˜áž¶áž“áž–áž¶áž€áŸ‹áž–áŸáž“áŸ’áž’áž“áž¹áž„áž…áž˜áŸ’áž›áž¾áž™ážŸáŸ†ážŽáž½ážšážšáž”ážŸáŸ‹áž¢áŸ’áž“áž€") && 
             !msg.documentReferences && (
              <div
                className="mt-3 flex items-center gap-2 p-2 pr-3 rounded-2xl border border-base-content/10 hover:border-primary/30 hover:bg-primary/5 transition-all duration-200 cursor-pointer"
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
                    className="w-10 h-10 sm:w-12 sm:h-12"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm sm:text-base font-medium truncate mb-1 hover:text-primary transition-colors">
                    {msg.fileName?.replace(/\.[^/.]+$/, "") || "PDF Document"}
                  </p>
                  {/* Role-based indicator badge */}
                  <p className="text-xs text-base-content/60">
                    View Only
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
                        className="flex items-center gap-2 p-2 pr-3 rounded-2xl border border-base-content/10 hover:border-primary/30 hover:bg-primary/5 transition-all duration-200 cursor-pointer"
                        onClick={() => handleViewPdf(docRef.file_url, docRef.file_name, docRef.doc_id)}
                      >
                        <div className="flex-shrink-0">
                          <Image
                            src="/PDFicon.svg"
                            alt="PDF"
                            width={40}
                            height={40}
                            className="w-10 h-10 sm:w-12 sm:h-12"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm sm:text-base font-medium truncate mb-1 hover:text-primary transition-colors">
                            {docRef.file_name?.replace(/\.[^/.]+$/, "") || "PDF Document"}
                          </p>
                          <p className="text-xs text-base-content/60">
                            {docRef.page_display && (
                              <span className="font-semibold text-primary">
                                {docRef.page_display} â€¢{" "}
                              </span>
                            )}
                            {docRef.chunks_count} chunks â€¢ Score: {docRef.max_score?.toFixed(3) || 'N/A'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <MessageActions
              msgId={msg.id}
              content={msg.content}
              copiedMessage={copiedMessage}
              onCopy={onCopy}
            />
          </ScrollArea>
        </div>
      </div>

    </>
  );
}


