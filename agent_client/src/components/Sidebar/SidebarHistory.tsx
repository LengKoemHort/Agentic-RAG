"use client";

import { Archive, Ellipsis, LucidePencil, MessageCircle, RotateCcw, Trash2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import Portal from "@/components/Portal";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";
import {
  deleteChatHistory,
  updateChatHistory,
} from "@/services/chats/chat-history.service";
import {
  archiveChatSession,
  bumpChatSession,
  getChatSessions,
  restoreChatSession,
} from "@/services/chats/chat.service";
import { ChatSession } from "@/types/chat-session-type";

function getSessionAnchorDate(session: ChatSession): string {
  return session.updated_at || session.created_at;
}

function getSessionGroupLabel(dateStr: string): string {
  const anchorDate = new Date(dateStr);
  const now = new Date();

  if (Number.isNaN(anchorDate.getTime())) {
    return "Unknown";
  }

  const isSameDay =
    anchorDate.getFullYear() === now.getFullYear() &&
    anchorDate.getMonth() === now.getMonth() &&
    anchorDate.getDate() === now.getDate();

  if (isSameDay) {
    return "Today";
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const isYesterday =
    anchorDate.getFullYear() === yesterday.getFullYear() &&
    anchorDate.getMonth() === yesterday.getMonth() &&
    anchorDate.getDate() === yesterday.getDate();

  if (isYesterday) {
    return "Yesterday";
  }

  const diffTime = now.getTime() - anchorDate.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays <= 7) {
    return "Last 7 Days";
  }

  if (diffDays <= 30) {
    return "Last 30 Days";
  }

  return "Older";
}

function formatSessionTimestamp(dateStr: string): string {
  const date = new Date(dateStr);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  const isSameYear = date.getFullYear() === now.getFullYear();

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(isSameYear ? {} : { year: "numeric" }),
  }).format(date);
}

function formatCompactMessageCount(count: number): string {
  return `${count} ${count === 1 ? "msg" : "msgs"}`;
}

export default function SidebarHistory() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const popupRef = useRef<HTMLDivElement | null>(null);

  const [activePopupSession, setActivePopupSession] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editedTitle, setEditedTitle] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<ChatSession | null>(null);
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [mutatingSessionId, setMutatingSessionId] = useState<string | null>(null);

  const currentSessionId = pathname?.startsWith("/c/")
    ? pathname.split("/c/")[1]
    : null;

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["sessions", showArchived ? "archived" : "active"],
    queryFn: () => getChatSessions({ archived: showArchived }),
  });

  const visibleSessions = useMemo(() => {
    return [...sessions]
      .filter((session) => session.message_count > 0)
      .sort((left, right) => {
        const leftDate = new Date(getSessionAnchorDate(left)).getTime();
        const rightDate = new Date(getSessionAnchorDate(right)).getTime();
        return rightDate - leftDate;
      });
  }, [sessions]);

  const sessionsByGroup = useMemo(() => {
    const grouped: Record<string, ChatSession[]> = {};

    visibleSessions.forEach((session) => {
      const group = getSessionGroupLabel(getSessionAnchorDate(session));
      if (!grouped[group]) {
        grouped[group] = [];
      }
      grouped[group].push(session);
    });

    return grouped;
  }, [visibleSessions]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(event.target as Node)) {
        setActivePopupSession(null);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      setActivePopupSession(null);

      if (showDeleteModal) {
        setShowDeleteModal(false);
        setSessionToDelete(null);
      }

      if (editingSessionId) {
        setEditingSessionId(null);
        setEditedTitle("");
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [editingSessionId, showDeleteModal]);

  useEffect(() => {
    setActivePopupSession(null);
    setEditingSessionId(null);
    setEditedTitle("");
  }, [showArchived]);

  const handleRename = (session: ChatSession) => {
    setEditingSessionId(session.id);
    setEditedTitle(session.title || "");
    setActivePopupSession(null);
  };

  const handleDeleteClick = (session: ChatSession) => {
    setSessionToDelete(session);
    setShowDeleteModal(true);
    setActivePopupSession(null);
  };

  const handleCancelDelete = () => {
    if (isDeleting) {
      return;
    }

    setShowDeleteModal(false);
    setSessionToDelete(null);
  };

  const saveTitle = async (sessionId: string) => {
    const nextTitle = editedTitle.trim();

    if (!nextTitle || isSavingTitle) {
      setEditingSessionId(null);
      return;
    }

    try {
      setIsSavingTitle(true);
      await updateChatHistory(sessionId, nextTitle);
      setEditingSessionId(null);
      setEditedTitle("");
      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
    } catch (error) {
      console.error("Rename failed", error);
    } finally {
      setIsSavingTitle(false);
    }
  };

  const handleSessionClick = async (sessionId: string) => {
    try {
      if (!showArchived && currentSessionId !== sessionId) {
        await bumpChatSession(sessionId);
        await queryClient.invalidateQueries({ queryKey: ["sessions"] });
      }

      router.push(`/c/${sessionId}`);
    } catch (error) {
      console.error("Failed to bump session", error);
      router.push(`/c/${sessionId}`);
    }
  };

  const handleArchiveToggle = async (session: ChatSession, nextArchived: boolean) => {
    if (mutatingSessionId) {
      return;
    }

    try {
      setMutatingSessionId(session.id);
      setActivePopupSession(null);

      if (nextArchived) {
        await archiveChatSession(session.id);
        if (currentSessionId === session.id) {
          router.push("/c");
        }
      } else {
        await restoreChatSession(session.id);
      }

      await queryClient.invalidateQueries({ queryKey: ["sessions"] });
    } catch (error) {
      console.error(`${nextArchived ? "Archive" : "Restore"} failed`, error);
    } finally {
      setMutatingSessionId(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-3 py-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-base-content/50">
          {showArchived ? "Archived" : "History"}
        </h2>
        <button
          type="button"
          onClick={() => setShowArchived((current) => !current)}
          className="text-xs text-base-content/50 transition-colors hover:text-base-content/70"
        >
          {showArchived ? "Active" : "Archived"}
        </button>
      </div>

      <div className="px-1 pb-1.5">
        {isLoading && (
          <div className="mx-1 flex items-center gap-2 rounded-lg px-3 py-2.5 text-[11px] text-base-content/55">
            <span className="loading loading-spinner loading-xs" />
            <span>{showArchived ? "Loading archived chats" : "Loading chat history"}</span>
          </div>
        )}

        {!isLoading && visibleSessions.length === 0 && (
          <div className="mx-1 rounded-xl px-3 py-4 text-center">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-base-200/70 text-base-content/55">
              {showArchived ? <Archive size={15} /> : <MessageCircle size={15} />}
            </div>
            <p className="mt-2.5 text-sm font-medium text-base-content/75">
              {showArchived ? "No archived chats" : "No conversations yet"}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-base-content/45">
              {showArchived
                ? "Archived conversations will appear here."
                : "Your recent chats will appear here after you send a message."}
            </p>
          </div>
        )}

        {!isLoading && visibleSessions.length > 0 && (
          <div className="space-y-2">
            {Object.entries(sessionsByGroup).map(([group, groupSessions]) => (
              <section key={group} className="space-y-0.5">
                <div className="px-1.5 text-[9px] font-medium uppercase tracking-[0.14em] text-base-content/28">
                  {group}
                </div>

                <ul className="space-y-0.5">
                  {groupSessions.map((session) => {
                    const isActive = session.id === currentSessionId;
                    const showPopup = activePopupSession === session.id;
                    const sessionTitle = session.title || "New conversation";
                    const sessionLanguage = getContentLanguage(sessionTitle);
                    const sessionTitleClass = getKhmerFontClass(sessionTitle);

                    return (
                      <li key={session.id} className="relative">
                        <div
                          className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors duration-150 ${
                            isActive
                              ? "bg-[#A53C6F]/20 text-base-content"
                              : "text-base-content/78 hover:bg-[#A53C6F]/20"
                          }`}
                        >
                          {editingSessionId === session.id ? (
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <div className="min-w-0 flex-1">
                                <input
                                  lang={getContentLanguage(editedTitle)}
                                  className={`w-full rounded-md border border-border/70 bg-base-100 px-2 py-1 text-sm text-base-content outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/12 ${getKhmerFontClass(editedTitle)}`}
                                  value={editedTitle}
                                  autoFocus
                                  maxLength={120}
                                  onChange={(event) => setEditedTitle(event.target.value)}
                                  onBlur={() => saveTitle(session.id)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                      void saveTitle(session.id);
                                    } else if (event.key === "Escape") {
                                      setEditingSessionId(null);
                                      setEditedTitle("");
                                    }
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSessionClick(session.id)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <div
                                  lang={sessionLanguage}
                                  title={sessionTitle}
                                  className={`min-w-0 flex-1 truncate text-sm font-medium leading-5 ${sessionTitleClass} ${
                                    isActive
                                      ? "text-base-content"
                                      : "text-base-content/80 hover:text-base-content"
                                  }`}
                                >
                                  {sessionTitle}
                                </div>
                              </button>

                              <button
                                type="button"
                                aria-label={`Open actions for ${sessionTitle}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setActivePopupSession(showPopup ? null : session.id);
                                }}
                                className={`flex shrink-0 items-center justify-center rounded-md p-1 transition-colors ${
                                  showPopup
                                    ? "bg-[#A53C6F]/20 text-base-content/75"
                                    : "text-base-content/40 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-[#A53C6F]/20 hover:text-base-content/65"
                                }`}
                              >
                                <Ellipsis size={13} />
                              </button>
                            </>
                          )}
                        </div>

                        {showPopup && editingSessionId !== session.id && (
                          <div
                            ref={popupRef}
                            className="absolute right-2 top-[calc(100%+0.3rem)] z-50 w-40 overflow-hidden rounded-lg border border-border/65 bg-base-100/96 p-1 shadow-xl backdrop-blur-xl"
                          >
                            {!showArchived && (
                              <>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleRename(session);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-base-content/78 transition hover:bg-base-200/75"
                                >
                                  <LucidePencil size={14} />
                                  <span>Rename</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={mutatingSessionId === session.id}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleArchiveToggle(session, true);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-base-content/78 transition hover:bg-base-200/75 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  <Archive size={14} />
                                  <span>
                                    {mutatingSessionId === session.id ? "Archiving..." : "Archive"}
                                  </span>
                                </button>
                              </>
                            )}

                            {showArchived && (
                              <button
                                type="button"
                                disabled={mutatingSessionId === session.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleArchiveToggle(session, false);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-base-content/78 transition hover:bg-base-200/75 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <RotateCcw size={14} />
                                <span>
                                  {mutatingSessionId === session.id ? "Restoring..." : "Restore"}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleDeleteClick(session);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-red-500 transition hover:bg-red-50"
                            >
                              <Trash2 size={14} />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {showDeleteModal && sessionToDelete && (
        <Portal>
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm"
            onClick={handleCancelDelete}
          >
            <div
              className="w-full max-w-sm rounded-[1.5rem] border border-border/60 bg-base-100 p-6 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-100 text-red-500">
                  <Trash2 size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-base-content">
                    Delete conversation
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-base-content/65">
                    This will permanently remove{" "}
                    <span className="font-medium text-base-content/80">
                      {sessionToDelete.title || "this conversation"}
                    </span>
                    .
                  </p>
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelDelete}
                  disabled={isDeleting}
                  className="btn btn-ghost"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    if (!sessionToDelete) {
                      return;
                    }

                    try {
                      setIsDeleting(true);
                      await deleteChatHistory(sessionToDelete.id);

                      if (currentSessionId === sessionToDelete.id) {
                        router.push("/c");
                      }

                      await queryClient.invalidateQueries({
                        queryKey: ["sessions"],
                      });
                    } catch (error) {
                      console.error("Delete failed", error);
                    } finally {
                      setIsDeleting(false);
                      setShowDeleteModal(false);
                      setSessionToDelete(null);
                    }
                  }}
                  className="btn border-none bg-red-500 text-white hover:bg-red-600 disabled:bg-red-300"
                >
                  {isDeleting ? "Deleting..." : "Delete"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
