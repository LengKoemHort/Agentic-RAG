"use client";

import React, { useEffect, useState, useRef } from "react";
import { Search, Mic, MicOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import ScrollArea from "@/components/ui/scroll-area";
import { logger } from "@/lib/logger";

interface DocumentSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface DocumentResult {
  id: string;
  title: string;
  document_type: string;
  department: string;
  published_date: string;
  code?: string;
}

export default function DocumentSearchModal({
  isOpen,
  onClose,
}: DocumentSearchModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DocumentResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (isOpen) {
      searchInputRef.current?.focus();
      initializeSpeechRecognition();
    }
  }, [isOpen]);

  const initializeSpeechRecognition = () => {
    if (typeof window !== "undefined" && "webkitSpeechRecognition" in window) {
      const recognition = new (window as any).webkitSpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "km-KH";

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setSearchQuery(transcript);
        performSearch(transcript);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.onerror = (event: any) => {
        logger.error('document-search', "Speech recognition error:", event.error);
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  };

  const startVoiceSearch = () => {
    if (recognitionRef.current && !isListening) {
      recognitionRef.current.start();
    }
  };

  const stopVoiceSearch = () => {
    if (recognitionRef.current && isListening) {
      recognitionRef.current.stop();
    }
  };

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchQuery.trim()) {
        performSearch(searchQuery);
      } else {
        setSearchResults([]);
      }
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  const performSearch = async (query: string) => {
    if (!query.trim()) return;

    setLoading(true);
    try {
      // Backend endpoint is pending integration.
      setSearchResults([]);
    } catch (error) {
      logger.error('document-search', "Error searching documents:", error);
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleDocumentClick = (documentId: string) => {
    router.push(`/d/${documentId}`);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    }
  };

  return (
    <dialog
      id="document_search_modal"
      className="modal z-[9999]"
      open={isOpen}
      onClose={onClose}
      onKeyDown={handleKeyDown}
    >
      <div className="modal-box surface-panel max-w-2xl border border-border/70">
        <button
          className="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
          onClick={onClose}
          aria-label="Close document search modal"
        >
          <X className="h-4 w-4" />
        </button>
        <h3 className="mb-4 text-base font-bold">Search Documents</h3>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search documents in Khmer or English..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-border bg-base px-10 py-2 pr-12 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <button
            onClick={isListening ? stopVoiceSearch : startVoiceSearch}
            className={`absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 transition-colors ${
              isListening ? "bg-red-100 text-red-600" : "hover:bg-muted"
            }`}
            aria-label={isListening ? "Stop voice search" : "Start voice search"}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        </div>

        <ScrollArea direction="vertical" containerClassName="max-h-96">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="h-6 w-6 animate-spin rounded-full border-b-2 border-primary" />
              <span className="ml-2 text-sm text-muted-foreground">Searching...</span>
            </div>
          ) : (
            <>
              {searchQuery.trim() ? (
                searchResults.length > 0 ? (
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-muted-foreground">
                      Search Results ({searchResults.length})
                    </h4>
                    <div className="space-y-1">
                      {searchResults.map((doc) => (
                        <div
                          key={doc.id}
                          onClick={() => handleDocumentClick(doc.id)}
                          className="cursor-pointer rounded-lg p-3 transition-colors hover:bg-muted"
                        >
                          <div className="truncate text-sm font-medium">{doc.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {doc.document_type} · {doc.department} · {doc.code || "No Code"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="py-8 text-center text-muted-foreground">
                    <div className="mb-2 text-base font-medium">No results</div>
                    <div className="text-sm">No documents found for "{searchQuery}"</div>
                    <div className="mt-1 text-xs">Try different keywords.</div>
                  </div>
                )
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  <div className="mb-2 text-base font-medium">Search documents</div>
                  <div className="text-sm">Start typing to search document metadata.</div>
                  <div className="mt-1 text-xs">Voice input supports Khmer.</div>
                </div>
              )}
            </>
          )}
        </ScrollArea>
      </div>

      <form method="dialog" className="modal-backdrop">
        <button onClick={onClose}>close</button>
      </form>
    </dialog>
  );
}

