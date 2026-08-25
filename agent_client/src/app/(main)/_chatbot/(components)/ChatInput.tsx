"use client";

import { Loader2, Mic, Send, X } from "lucide-react";
import React, { useRef, useEffect, useState, useCallback } from "react";
import { getDocumentSuggestions } from "@/services/documents/document.service";
import { useAudioRecorder } from "@/hooks/useAudioRecorder";
import { containsKhmerScript, getKhmerFontClass } from "@/lib/language";
import StopButton from "./StopButton";
import DocumentDropdown from "./DocumentDropdown";
import VoiceRecordingUI from "./VoiceRecordingUI";
import { logger } from "@/lib/logger";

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
  dropdownPosition?: "up" | "down";
}

interface SelectedDocumentContext {
  displayName: string;
  documentType?: string;
  docId?: string;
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

function extractMentionPrefixes(text: string) {
  let remainingText = text.trim();
  let mentionName: string | null = null;
  const mentionPattern = /^\(@([^)]+)\)\s*\|\s*(.*)$/;

  while (true) {
    const mentionMatch = remainingText.match(mentionPattern);
    if (!mentionMatch) {
      break;
    }

    mentionName = mentionMatch[1].trim();
    remainingText = mentionMatch[2].trim();
  }

  return { cleanText: remainingText, mentionName };
}

export default function ChatInput({
  onSendMessage,
  isLoading = false,
  onStop,
  dropdownPosition = "up",
}: ChatInputProps) {
  const [message, setMessage] = useState("");
  const [selectedDocument, setSelectedDocument] = useState<SelectedDocumentContext | null>(null);
  const [showDocumentPicker, setShowDocumentPicker] = useState(false);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [filteredDocuments, setFilteredDocuments] = useState<FilterableItem[]>([]);
  const [atPosition, setAtPosition] = useState(-1);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const documentsRef = useRef<HTMLDivElement>(null);

  const resizeTextarea = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 220) + "px";
  }, []);

  const buildSelectedDocument = useCallback((doc: FilterableItem): SelectedDocumentContext | null => {
    if (doc.label === "@list") {
      return null;
    }

    if (doc.id.startsWith("type-")) {
      return {
        displayName: doc.typeName || doc.key,
        documentType: doc.typeName || doc.key,
      };
    }

    return {
      displayName: doc.fileName,
      documentType: doc.typeName,
      docId: doc.id,
    };
  }, []);

  const resolveSelectedDocument = useCallback(
    (docName: string | null): SelectedDocumentContext | null => {
      if (!docName || docName.toLowerCase() === "all") {
        return null;
      }

      const matchedDoc = documents.find(
        (doc) =>
          doc.fileName.toLowerCase().includes(docName.toLowerCase()) ||
          docName.toLowerCase().includes(doc.fileName.toLowerCase()) ||
          doc.key.toLowerCase() === docName.toLowerCase()
      );

      if (!matchedDoc) {
        return { displayName: docName };
      }

      return buildSelectedDocument(matchedDoc);
    },
    [buildSelectedDocument, documents]
  );

  const { isRecording, audioLevel, duration, startRecording, stopRecording, cancelRecording } =
    useAudioRecorder({
      onRecordingComplete: (blob, recordingDuration) => {
        const voiceText = selectedDocument ? `(@${selectedDocument.displayName}) | ` : "";
        onSendMessage(
          voiceText,
          blob,
          recordingDuration,
          selectedDocument?.documentType,
          selectedDocument?.docId
        );
      },
      onError: (error) => {
        logger.warn('chat-input', "[ChatInput] Recording error:", error.message);
        setMicrophoneError(`Could not access microphone: ${error.message}`);
        setTimeout(() => setMicrophoneError(null), 5000);
      },
    });

  const DOCUMENT_REFRESH_INTERVAL_MS = 30000;
  const DOCUMENT_REQUEST_TIMEOUT_MS = 3600000;

  const documentSuggestionCacheRef = useRef<DocumentItem[]>([]);
  const documentSuggestionFetchedAtRef = useRef<number>(0);
  const documentSuggestionRequestRef = useRef<Promise<DocumentItem[]> | null>(null);

  function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error("Document suggestion request timed out"));
      }, timeoutMs);

      promise
        .then((value) => {
          window.clearTimeout(timeoutId);
          resolve(value);
        })
        .catch((error) => {
          window.clearTimeout(timeoutId);
          reject(error);
        });
    });
  }

  const fetchDocuments = useCallback(async (options?: { force?: boolean }) => {
    const force = options?.force ?? false;
    const now = Date.now();
    const hasCachedDocuments = documentSuggestionCacheRef.current.length > 0;

    if (!force && hasCachedDocuments && now - documentSuggestionFetchedAtRef.current < DOCUMENT_REFRESH_INTERVAL_MS) {
      setDocuments(documentSuggestionCacheRef.current);
      setFilteredDocuments((currentFiltered) => {
        if (!showDocumentPicker) {
          return documentSuggestionCacheRef.current;
        }
        return currentFiltered.length > 0 ? currentFiltered : documentSuggestionCacheRef.current;
      });
      setIsLoadingDocuments(false);
      return;
    }

    if (documentSuggestionRequestRef.current) {
      return documentSuggestionRequestRef.current;
    }

    const request = (async (): Promise<DocumentItem[]> => {
      if (!hasCachedDocuments) {
        setIsLoadingDocuments(true);
      }

      try {
        const data = await withTimeout(
          getDocumentSuggestions(),
          DOCUMENT_REQUEST_TIMEOUT_MS
        );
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
        documentSuggestionCacheRef.current = allDocs;
        documentSuggestionFetchedAtRef.current = Date.now();
        setDocuments(allDocs);
        setFilteredDocuments((currentFiltered) => {
          if (!showDocumentPicker) {
            return allDocs;
          }
          return currentFiltered.length > 0 ? currentFiltered : allDocs;
        });
        return allDocs;
      } catch (error) {
        logger.error('chat-input', "Error fetching documents:", error);
        return documentSuggestionCacheRef.current;
      } finally {
        setIsLoadingDocuments(false);
        documentSuggestionRequestRef.current = null;
      }
    })();

    documentSuggestionRequestRef.current = request;
    return request;
  }, [DOCUMENT_REQUEST_TIMEOUT_MS, showDocumentPicker]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    const handleWindowFocus = () => {
      fetchDocuments();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchDocuments();
      }
    };

    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchDocuments]);

  useEffect(() => {
    if (showDocumentPicker) {
      fetchDocuments();
    }
  }, [fetchDocuments, showDocumentPicker]);

  useEffect(() => {
    const handleEditMessage = (event: CustomEvent) => {
      const editText = event.detail;
      if (editText && typeof editText === "string") {
        const { cleanText, mentionName } = extractMentionPrefixes(editText);
        setMessage(cleanText);
        setSelectedDocument(resolveSelectedDocument(mentionName));
        setTimeout(() => {
          textareaRef.current?.focus();
          textareaRef.current?.setSelectionRange(cleanText.length, cleanText.length);
        }, 0);
      }
    };

    window.addEventListener("editMessage", handleEditMessage as EventListener);
    return () => window.removeEventListener("editMessage", handleEditMessage as EventListener);
  }, [resolveSelectedDocument]);

  useEffect(() => {
    resizeTextarea();
  }, [message, resizeTextarea]);

  useEffect(() => {
    const textarea = textareaRef.current;
    const resizeTarget = textarea?.parentElement;

    if (!resizeTarget || typeof ResizeObserver === "undefined") {
      const handleWindowResize = () => {
        window.requestAnimationFrame(resizeTextarea);
      };

      handleWindowResize();
      window.addEventListener("resize", handleWindowResize);
      return () => window.removeEventListener("resize", handleWindowResize);
    }

    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(resizeTextarea);
    });

    observer.observe(resizeTarget);
    window.requestAnimationFrame(resizeTextarea);

    return () => observer.disconnect();
  }, [resizeTextarea]);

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
          doc.label.replace("@", "").toLowerCase().includes(searchTerm) ||
          doc.fileName.toLowerCase().includes(searchTerm) ||
          doc.key.toLowerCase().includes(searchTerm)
      );

      if ("@list".includes("@" + searchTerm) || searchTerm === "") {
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
    const selectionStart = textareaRef.current?.selectionStart || atPosition;
    const afterAt = message.substring(selectionStart);
    const newValue = (beforeAt + afterAt).replace(/\s{2,}/g, " ").trimStart();

    setMessage(newValue);
    setSelectedDocument(buildSelectedDocument(doc));
    setFilteredDocuments(documents);
    setShowDocumentPicker(false);
    setAtPosition(-1);

    setTimeout(() => {
      textareaRef.current?.focus();
      const newPos = Math.min(beforeAt.length, newValue.length);
      textareaRef.current?.setSelectionRange(newPos, newPos);
    }, 0);
  };

  const parseMessage = useCallback(
    (text: string) => {
      const prefixedMessage = extractMentionPrefixes(text);
      let cleanText = prefixedMessage.cleanText.trim();
      let effectiveSelectedDocument = prefixedMessage.mentionName
        ? resolveSelectedDocument(prefixedMessage.mentionName)
        : selectedDocument;

      if (text.toLowerCase().includes("@list")) {
        cleanText = text.replace(/@list\s*/gi, "").trim();
        effectiveSelectedDocument = null;
      }

      return { cleanText, selected: effectiveSelectedDocument };
    },
    [resolveSelectedDocument, selectedDocument]
  );

  const handleSubmit = () => {
    if (isLoading) return;

    const { cleanText, selected } = parseMessage(message);

    if (cleanText.trim()) {
      const effectiveDisplayDoc = selected?.displayName || "All";
      const finalText = `(@${effectiveDisplayDoc}) | ${cleanText}`;
      setMessage("");
      setSelectedDocument(null);
      onSendMessage(finalText, undefined, undefined, selected?.documentType, selected?.docId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isLoading) {
      e.preventDefault();
      return;
    }

    if (showDocumentPicker && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter")) {
      e.preventDefault();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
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
    setSelectedDocument(null);
  };

  const hasMessage = message.trim().length > 0;
  const canSubmit = hasMessage && !isSubmitting;
  const isKhmerMessage = containsKhmerScript(message);

  return (
    <div className="relative w-full" ref={documentsRef}>
      {microphoneError && (
        <div className="mb-1.5 ml-1">
          <span className="inline-flex items-center rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive sm:text-xs">
            {microphoneError}
          </span>
        </div>
      )}
      {selectedDocument && !isRecording && !microphoneError && (
        <div className="mb-1.5 ml-1 flex items-center gap-1.5">
          <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary sm:text-xs">
            {selectedDocument.displayName}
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
        <div className="flex items-center px-2.5 py-1.5 sm:px-3.5 sm:py-2">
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
                className={`-ml-0.5 mt-1 flex items-center justify-center rounded-lg p-1.5 transition-all duration-200 hover:bg-primary/8 ${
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
                className={`mx-2 max-h-40 flex-1 resize-none self-center border-none bg-transparent py-0 text-[13px] leading-5 text-foreground outline-none placeholder:text-muted-foreground/75 sm:text-sm disabled:cursor-not-allowed disabled:opacity-60 ${getKhmerFontClass(message)}`}
                placeholder={isLoading ? "Waiting for the response to finish..." : "Ask me anything about your documents..."}
                value={message}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
                rows={1}
                style={{ minHeight: 20 }}
              />

              {isLoading ? (
                onStop ? (
                  <StopButton
                    onClick={onStop}
                    isLoading={isLoading}
                    className="p-1.5"
                  />
                ) : (
                  <button
                    type="button"
                    disabled
                    className="mt-1 flex items-center justify-center rounded-lg bg-primary p-1.5 text-white shadow-sm sm:p-2"
                  >
                    <Loader2 className="h-4 w-4 animate-spin sm:h-[18px] sm:w-[18px]" />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className={`mt-1 flex items-center justify-center rounded-lg p-1.5 transition-all duration-200 sm:p-2 ${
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
        position={dropdownPosition}
      />
    </div>
  );
}


