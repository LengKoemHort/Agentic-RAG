"use client";

import { Mic, Sparkles, Send, X } from "lucide-react";
import React, { useRef, useEffect, useState, useCallback } from "react";
import { getAllDocuments } from "@/services/documents/document.service";
import { useAudioRecorder } from "@/hooks/useAudioRecorder";
import { containsKhmerScript, getKhmerFontClass } from "@/lib/language";
import StopButton from "./StopButton";
import DocumentDropdown from "./DocumentDropdown";
import VoiceRecordingUI from "./VoiceRecordingUI";

interface ChatInputProps {
  onSendMessage: (
    text: string,
    voiceBlob?: Blob,
    voiceDuration?: number,
    documentType?: string,
    docId?: string
  ) => void;
  isLoading?: boolean;
  onStop?: () => void;
}

interface DocumentItem {
  id: string;
  key: string;
  typeName: string;
  label: string;
  fileName: string;
}

interface FilterableItem extends DocumentItem {
  isSpecialCommand?: boolean;
}

const SPECIAL_COMMANDS: FilterableItem[] = [
  { id: "cmd-list", key: "list", typeName: "", label: "@list", fileName: "", isSpecialCommand: true }
];

export default function ChatInput({ onSendMessage, isLoading = false, onStop }: ChatInputProps) {
  const [message, setMessage] = useState("");
  const [selectedDocument, setSelectedDocument] = useState<string>("");
  const [showDocumentPicker, setShowDocumentPicker] = useState(false);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [filteredDocuments, setFilteredDocuments] = useState<FilterableItem[]>([]);
  const [atPosition, setAtPosition] = useState(-1);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const documentsRef = useRef<HTMLDivElement>(null);

  const { isRecording, audioLevel, duration, startRecording, stopRecording, cancelRecording } =
    useAudioRecorder({
      onRecordingComplete: (blob, recordingDuration) => {
        const voiceText = selectedDocument ? `(@${selectedDocument}) | ` : "";
        onSendMessage(voiceText, blob, recordingDuration, undefined, undefined);
      },
      onError: () => {
        alert("Could not access microphone. Please check permissions.");
      },
    });

  const fetchDocuments = useCallback(async () => {
    setIsLoadingDocuments(true);
    try {
      const data = await getAllDocuments();
      const docTypes = new Map<string, DocumentItem>();
      const individualDocs: DocumentItem[] = [];

      data.forEach((doc: any) => {
        const docType = doc.file_type || doc.document_type || doc.type?.name || doc.doc_type || "document";
        const docId = doc.id;
        const fileName = doc.file_name || doc.title || "Unnamed Document";

        if (!docTypes.has(docType)) {
          docTypes.set(docType, {
            id: `type-${docType}`,
            key: docType,
            typeName: docType,
            label: `@${docType}`,
            fileName: docType,
          });
        }

        individualDocs.push({
          id: docId,
          key: docId,
          typeName: docType,
          label: `@${fileName}`,
          fileName: fileName,
        });
      });

      const allDocs = [...Array.from(docTypes.values()), ...individualDocs];
      setDocuments(allDocs);
      setFilteredDocuments(allDocs);
    } catch (error) {
      console.error("Error fetching documents:", error);
    } finally {
      setIsLoadingDocuments(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    const handleEditMessage = (event: CustomEvent) => {
      const editText = event.detail;
      if (editText && typeof editText === "string") {
        setMessage(editText);
        setTimeout(() => {
          textareaRef.current?.focus();
          textareaRef.current?.setSelectionRange(editText.length, editText.length);
        }, 0);
      }
    };

    window.addEventListener("editMessage", handleEditMessage as EventListener);
    return () => window.removeEventListener("editMessage", handleEditMessage as EventListener);
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = Math.min(textarea.scrollHeight, 220) + "px";
    }
  }, [message]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (documentsRef.current && !documentsRef.current.contains(event.target as Node)) {
        setShowDocumentPicker(false);
      }
    };

    if (showDocumentPicker) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showDocumentPicker]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;
    setMessage(newValue);

    const lastAtIndex = newValue.lastIndexOf("@", cursorPos - 1);
    const nextSpaceIndex = newValue.indexOf(" ", lastAtIndex);

    if (lastAtIndex !== -1 && (nextSpaceIndex === -1 || cursorPos <= nextSpaceIndex)) {
      const searchTerm = newValue.substring(lastAtIndex + 1, cursorPos).toLowerCase();

      let filtered: FilterableItem[] = documents.filter(
        (doc) =>
          doc.label.toLowerCase().includes(searchTerm) ||
          doc.key.toLowerCase().includes(searchTerm)
      );

      if ("@list".includes("@" + searchTerm)) {
        filtered = [...SPECIAL_COMMANDS, ...filtered];
      }

      setFilteredDocuments(filtered);
      setShowDocumentPicker(true);
      setAtPosition(lastAtIndex);
    } else {
      setShowDocumentPicker(false);
      setAtPosition(-1);
    }
  };

  const selectDocument = (doc: FilterableItem) => {
    if (atPosition === -1) return;

    const beforeAt = message.substring(0, atPosition);
    const afterAt = message.substring(textareaRef.current?.selectionStart || atPosition);
    const docLabel = doc.label.replace("@", "");
    const newValue = beforeAt + `(@${docLabel}) | ` + afterAt;

    setMessage(newValue);

    if (doc.label === "@list") {
      setSelectedDocument("");
      setFilteredDocuments(documents);
    } else if (doc.id.startsWith("type-")) {
      setSelectedDocument(doc.typeName || doc.key);
    } else {
      setSelectedDocument(doc.fileName);
    }

    setShowDocumentPicker(false);
    setAtPosition(-1);

    setTimeout(() => {
      textareaRef.current?.focus();
      const formattedLength = `(@${docLabel}) | `.length;
      const newPos = beforeAt.length + formattedLength;
      textareaRef.current?.setSelectionRange(newPos, newPos);
    }, 0);
  };

  const parseMessage = useCallback(
    (text: string) => {
      let cleanText = text;
      let docType: string | undefined;
      let docId: string | undefined;
      let displayDoc = "All"; // Default to ALL when no document is mentioned

      const newFormatRegex = /^\s*\(@([^)]+)\)\s*\|(.+)$/;
      const newFormatMatch = text.trim().match(newFormatRegex);

      if (newFormatMatch) {
        const docName = newFormatMatch[1].trim();
        cleanText = newFormatMatch[2].trim();
        displayDoc = docName;

        const matchedDoc = documents.find(
          (doc) =>
            doc.fileName.toLowerCase().includes(docName.toLowerCase()) ||
            docName.toLowerCase().includes(doc.fileName.toLowerCase())
        );

        if (matchedDoc) {
          if (matchedDoc.id.startsWith("type-")) {
            docType = matchedDoc.typeName || matchedDoc.key;
          } else {
            docId = matchedDoc.id;
            docType = matchedDoc.typeName;
          }
        } else if (docName.toLowerCase() === "all") {
          docType = undefined;
          docId = undefined;
        }

        setSelectedDocument(displayDoc);
        return { cleanText, docType, docId, displayDoc };
      }

      if (text.toLowerCase().includes("@list")) {
        const regex = /@list\s*/gi;
        cleanText = text.replace(regex, "").trim();
        setSelectedDocument("");
        return { cleanText, docType: "", docId: undefined, displayDoc: "" };
      }

      for (const doc of documents) {
        const regex = new RegExp(`${doc.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`, "gi");
        if (regex.test(text)) {
          if (doc.id.startsWith("type-")) {
            docType = doc.typeName || doc.key;
            docId = undefined;
            displayDoc = doc.typeName || doc.key;
          } else {
            docId = doc.id;
            docType = doc.typeName;
            displayDoc = doc.fileName;
          }
          cleanText = text.replace(regex, "").trim();
          break;
        }
      }

      // When no document is explicitly mentioned, query all documents
      if (!displayDoc || displayDoc === "All") {
        displayDoc = "All";
        docType = undefined;
        docId = undefined;
      }

      setSelectedDocument(displayDoc);
      return { cleanText, docType, docId, displayDoc };
    },
    [documents]
  );

  const handleSubmit = () => {
    const { cleanText, docType, docId, displayDoc } = parseMessage(message);

    if (cleanText.trim()) {
      // If user explicitly mentions a document, use that specific document
      // If user doesn't mention any document, query ALL documents
      let effectiveDocType = docType;
      let effectiveDocId = docId;
      let effectiveDisplayDoc = displayDoc;

      // If no document is explicitly mentioned in this message, query all documents
      if (!effectiveDocType && !effectiveDocId) {
        effectiveDisplayDoc = "All";
      }
      
      // Always include document context in the message
      const finalText = `(@${effectiveDisplayDoc}) | ${cleanText}`;
      setMessage("");
      setSelectedDocument("");
      onSendMessage(finalText, undefined, undefined, effectiveDocType || undefined, effectiveDocId || undefined);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showDocumentPicker && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter")) {
      e.preventDefault();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      setIsSubmitting(true);
      handleSubmit();
      setTimeout(() => setIsSubmitting(false), 100);
    }

    if (e.key === "Escape") {
      setShowDocumentPicker(false);
    }
  };

  const removeSelectedDocument = () => {
    setSelectedDocument("");
  };

  const hasMessage = message.trim().length > 0;
  const canSubmit = hasMessage && !isLoading && !isSubmitting;
  const isKhmerMessage = containsKhmerScript(message);

  return (
    <div className="relative w-full" ref={documentsRef}>
      {selectedDocument && !isRecording && (
        <div className="mb-1.5 ml-1 flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">From:</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary sm:text-xs">
            <Sparkles className="h-3 w-3" />
            {selectedDocument}
          </span>
          <button
            type="button"
            onClick={removeSelectedDocument}
            className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            aria-label="Clear selected document"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      <div className="relative rounded-[1.125rem] border border-border/80 bg-base-100 shadow-[0_6px_16px_rgba(15,23,42,0.04)] transition-all duration-300 hover:border-primary/15">
        <div className="flex items-center px-2.5 py-2 sm:px-3.5 sm:py-2.5">
          {isRecording ? (
            <VoiceRecordingUI
              isRecording={isRecording}
              audioLevel={audioLevel}
              duration={duration}
              onCancel={cancelRecording}
              onConfirm={stopRecording}
            />
          ) : (
            <>
              <button
                type="button"
                className={`-ml-0.5 rounded-lg p-1.5 transition-all duration-200 hover:bg-primary/8 ${
                  isLoading ? "opacity-30 pointer-events-none" : ""
                }`}
                onClick={!isLoading ? startRecording : undefined}
                disabled={isLoading}
              >
                <Mic className="h-4 w-4 text-muted-foreground sm:h-[18px] sm:w-[18px]" />
              </button>

              <textarea
                ref={textareaRef}
                lang={isKhmerMessage ? "km" : "en"}
                className={`mx-2 max-h-40 flex-1 resize-none border-none bg-transparent py-0 text-[13px] leading-5 text-foreground outline-none placeholder:text-muted-foreground/75 sm:text-sm ${getKhmerFontClass(message)}`}
                placeholder={isLoading ? "Thinking..." : "Ask me anything about your documents..."}
                value={message}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                rows={1}
                style={{ minHeight: 20 }}
                disabled={isLoading}
              />

              {isLoading && onStop ? (
                <StopButton
                  onClick={onStop}
                  isLoading={isLoading}
                  className="p-1.5"
                />
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className={`rounded-lg p-1.5 transition-all duration-200 sm:p-2 ${
                    canSubmit 
                      ? "bg-primary text-white shadow-sm hover:bg-primary/90" 
                      : "text-muted-foreground/60"
                  }`}
                >
                  <Send className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <DocumentDropdown
        show={showDocumentPicker}
        documents={documents}
        filteredDocuments={filteredDocuments}
        isLoading={isLoadingDocuments}
        onSelect={selectDocument}
      />
    </div>
  );
}


