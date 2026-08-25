"use client";

import React, { useEffect, useState, useRef } from "react";
import { MessageSquareText, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import ScrollArea from "@/components/ui/scroll-area";
import { logger } from "@/lib/logger";
import {
  getChatSessions,
  searchChatSessionsWithContent,
  createNewChatSession,
} from "@/services/chats/chat.service";
import { ChatSession } from "@/types/chat-session-type";

export default function SearchModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChatSession[]>([]);
  const [recentSessions, setRecentSessions] = useState<ChatSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (isOpen) {
      loadRecentSessions();
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchQuery.trim()) {
        performSearch(searchQuery);
      } else {
        setSearchResults([]);
        setSelectedIndex(-1);
      }
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const displaySessions = searchQuery.trim() ? searchResults : recentSessions;

      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          prev < displaySessions.length - 1 ? prev + 1 : prev
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev > -1 ? prev - 1 : -1));
      } else if (e.key === "Enter" && selectedIndex >= 0) {
        e.preventDefault();
        handleSessionClick(displaySessions[selectedIndex].id);
      }
    };

    if (isOpen) {
      document.addEventListener("keydown", handleKeyDown);
      return () => document.removeEventListener("keydown", handleKeyDown);
    }
  }, [isOpen, selectedIndex, searchQuery, searchResults, recentSessions, onClose]);

  const loadRecentSessions = async () => {
    try {
      const sessions = await getChatSessions();
      setRecentSessions(sessions.filter((s) => s.message_count > 0).slice(0, 10));
    } catch (error) {
      logger.error('search', "Error loading recent sessions:", error);
    }
  };

  const performSearch = async (query: string) => {
    if (!query.trim()) return;

    setLoading(true);
    try {
      const sessions = await searchChatSessionsWithContent(query);
      setSearchResults(sessions);
    } catch (error) {
      logger.error('search', "Error searching sessions:", error);
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSessionClick = (sessionId: string) => {
    router.push(`/c/${sessionId}`);
    onClose();
  };

  const handleNewChat = async () => {
    try {
      const newSession = await createNewChatSession();
      router.push(`/c/${newSession.id}`);
      onClose();
    } catch (error) {
      logger.error('search', "Failed to create new chat:", error);
      router.push("/c");
      onClose();
    }
  };

  const getSessionGroupLabel = (dateString: string): string => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 1) return "Today";
    if (diffDays <= 7) return "Last 7 Days";
    if (diffDays <= 30) return "Last 30 Days";
    return "Older";
  };

  const displaySessions = searchQuery.trim() ? searchResults : recentSessions;

  return (
    <dialog
      id="search_modal"
      className="modal z-[9999]"
      open={isOpen}
      onClose={onClose}
    >
      <div className="modal-box surface-panel border border-border/70">
        <button
          className="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
          onClick={onClose}
          aria-label="Close search modal"
        >
          <X className="h-4 w-4" />
        </button>
        <h3 className="mb-4 text-base font-bold">Search Chats</h3>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search chats..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-border bg-base px-10 py-2 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>

        <button
          onClick={handleNewChat}
          className="mb-4 flex w-full items-center gap-3 rounded-lg bg-primary/10 p-3 text-left transition-colors hover:bg-primary/15"
        >
          <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-primary">
            <MessageSquareText className="h-5 w-5" />
          </div>
          <span className="font-medium text-primary">New chat</span>
        </button>

        <ScrollArea direction="vertical" containerClassName="max-h-96">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="h-6 w-6 animate-spin rounded-full border-b-2 border-primary" />
              <span className="ml-2 text-sm text-muted-foreground">Searching...</span>
            </div>
          ) : (
            <>
              {searchQuery.trim() && (
                <h4 className="mb-2 text-sm font-semibold text-muted-foreground">
                  Search Results ({searchResults.length})
                </h4>
              )}
              {!searchQuery.trim() && recentSessions.length > 0 && (
                <h4 className="mb-2 text-sm font-semibold text-muted-foreground">Recent Chats</h4>
              )}

              {displaySessions.length > 0 ? (
                <div className="space-y-1">
                  {displaySessions.map((session, index) => (
                    <div
                      key={session.id}
                      onClick={() => handleSessionClick(session.id)}
                      className={`cursor-pointer rounded-lg p-3 transition-colors ${
                        selectedIndex === index
                          ? "bg-primary text-white"
                          : "hover:bg-muted"
                      }`}
                    >
                      <div className="truncate text-sm font-medium">
                        {session.title || "Untitled"}
                      </div>
                      <div
                        className={`text-xs ${
                          selectedIndex === index
                            ? "text-white/75"
                            : "text-muted-foreground"
                        }`}
                      >
                        {getSessionGroupLabel(session.created_at)} · {session.message_count} messages
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-muted-foreground">
                  {searchQuery.trim() ? (
                    <>
                      <div className="mb-2 text-base font-medium">No results</div>
                      <div className="text-sm">No chats found for "{searchQuery}"</div>
                      <div className="mt-1 text-xs">Try different keywords.</div>
                    </>
                  ) : (
                    <>
                      <div className="mb-2 text-base font-medium">No history</div>
                      <div className="text-sm">Start a new conversation.</div>
                    </>
                  )}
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

