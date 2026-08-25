"use client";

import { ChatMessage } from "@/types/message-type";
import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import ChatInput from "../(components)/ChatInput";
import MessageCard from "../(components)/message-card";
import { useParams, useRouter } from "next/navigation";
import transformBackendMessage from "@/lib/chat-message-transform";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askBot, streamBotResponse, getChatSessionMessages, getChatSessions } from "@/services/chats/chat.service";
import { ArrowDown, FileText, MessageCircle, Lightbulb } from "lucide-react";
import { extractSuggestions } from "@/lib/suggestion-utils";
import { isTimeoutError, isNetworkError } from "@/lib/error-handler";

import { useChatContext } from "@/context/ChatContext";
import ScrollArea from "@/components/ui/scroll-area";
import { useUser } from "@/context/UserContext";
import { useChatAutoScroll } from "@/hooks/useChatAutoScroll";
import { useOptimizedStreaming } from "@/hooks/useOptimizedStreaming";
import { logger } from "@/lib/logger";

const extractSessionId = (payload: any): string | undefined => {
  if (!payload || typeof payload !== "object") return undefined;

  const rawSession =
    payload.session_id ??
    payload.data?.session_id ??
    payload.body?.session_id ??
    payload.session ??
    payload.data?.session ??
    payload.body?.session;

  if (typeof rawSession === "string" && rawSession.trim()) {
    return rawSession;
  }

  if (rawSession && typeof rawSession === "object" && typeof rawSession.id === "string") {
    return rawSession.id;
  }

  return undefined;
};

const withReferenceHtml = (reference: any) => {
  if (!reference || typeof reference !== "object") return reference;
  const html = typeof reference.html === "string" ? reference.html : "";
  return { ...reference, html };
};

const formatPageDisplay = (pages?: unknown, page?: unknown): string => {
  const pageList = Array.isArray(pages)
    ? pages.map((p) => Number(p)).filter((p) => Number.isFinite(p))
    : [];
  if (pageList.length > 0) return `page ${pageList.join(",")}`;
  const onePage = Number(page);
  return Number.isFinite(onePage) ? `page ${onePage}` : "N/A";
};

export default function Chatbot() {
  const {
    messages,
    setMessages,
    isChatStarted,
    setIsChatStarted,
    currentSessionId,
    setCurrentSessionId,
    clearChat,
  } = useChatContext();

  const { hasDownloadPrivilege } = useUser();

  // Router and params - must be declared before useEffects
  const { id } = useParams();
  const router = useRouter();
  const sessionId = Array.isArray(id) ? id[0] : (id ?? null);

  // Local hydration state to avoid SSR issues
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    setIsHydrated(true);
  }, []);

  // Validate session when on /c (no session ID) - check if current session still exists
  const { data: sessions = [], isFetched: hasFetchedSessions } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => getChatSessions(),
    enabled: !sessionId, // Only run when no session ID in URL
  });

  useEffect(() => {
    // When on /c (no session ID), verify current session is valid
    if (!sessionId && isHydrated && hasFetchedSessions) {
      const currentSessionIdFromContext = currentSessionId;

      // If there's a current session ID in context, check if it still exists
      if (currentSessionIdFromContext) {
        const sessionExists = sessions.some((s: any) => s.id === currentSessionIdFromContext);
        if (!sessionExists) {
          // Session was deleted - reset to new chat
          clearChat();
        }
      } else if (!currentSessionIdFromContext && messages.length > 0 && !isChatStarted) {
        // No session AND no active chat in progress — orphaned state, reset it
        clearChat();
      }
    }
  }, [sessionId, sessions, currentSessionId, messages, isChatStarted, isHydrated, hasFetchedSessions, clearChat]);

  const [uiError, setUiError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Keep document context for follow-up suggestions.
  const activeDocumentTypeRef = useRef<string | undefined>(undefined);
  const activeDocIdRef = useRef<string | undefined>(undefined);

  // Refs
  const streamControllerRef = useRef<{ close: () => void; abort: () => void } | null>(null);
  // Holds the fallback timeout for streaming (cleared when onComplete/onError fires)
  const streamTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Optimized streaming hook - immediate updates like Google AI
  const streaming = useOptimizedStreaming({
    throttleMs: 0,  // No throttling - display content immediately as it arrives
  });

  const isBotTyping = messages.some(msg => msg.id === "bot-streaming" && msg.isTyping);
  const lastMessageSignature = useMemo(() => {
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) {
      return "empty";
    }

    return `${messages.length}:${lastMessage.id}:${lastMessage.content?.length || 0}:${lastMessage.isTyping ? "typing" : "idle"}`;
  }, [messages]);

  const {
    containerRef: messageListRef,
    isNearBottom,
    scrollToBottom,
    maybeScrollToBottom,
  } = useChatAutoScroll<HTMLDivElement>({
    bottomOffset: 120,
    isStreaming: isBotTyping,
  });

  // Set up streaming callbacks
  useEffect(() => {
    streaming.onUpdate((content: string) => {
      // Batched update - only update state when the hook tells us to
      setMessages((prev: ChatMessage[]) => {
        const botStreamingIndex = prev.findIndex(msg => msg.id === "bot-streaming");
        if (botStreamingIndex === -1) return prev;

        const updatedMessages = [...prev];
        const currentStreamingMsg = updatedMessages[botStreamingIndex];
        const newAnswer = JSON.stringify({ answers: [{ text: content }] });

        // Only update if content actually changed
        if (currentStreamingMsg.content !== content) {
          updatedMessages[botStreamingIndex] = {
            ...currentStreamingMsg,
            content: content,
            answer: newAnswer,
            isTyping: true,
          };
          
          // Trigger auto-scroll during streaming
          setTimeout(() => maybeScrollToBottom(), 10);
          
          return updatedMessages;
        }
        return prev;
      });
    });

    streaming.onComplete((response: any) => {
      if (streamTimeoutRef.current) {
        clearTimeout(streamTimeoutRef.current);
        streamTimeoutRef.current = null;
      }
      const responseSuggestions = extractSuggestions(response);
      const suggestionsFieldPresent = Boolean(
        response &&
          typeof response === "object" &&
          (
            Object.prototype.hasOwnProperty.call(response, "suggestions") ||
            Object.prototype.hasOwnProperty.call(response?.data || {}, "suggestions") ||
            Object.prototype.hasOwnProperty.call(response?.body || {}, "suggestions")
          )
      );
      if (responseSuggestions) {
        console.log('[FollowUp] Streaming onComplete found suggestions:', responseSuggestions.length);
      } else if (suggestionsFieldPresent) {
        console.log('[FollowUp] Streaming onComplete: suggestions intentionally empty');
      } else {
        logger.warn('chat', '[FollowUp] Streaming onComplete: no suggestions extracted. Response keys:', Object.keys(response || {}).join(','));
      }
      const responseSessionId = extractSessionId(response);
      setUiError(null);

      // Update session ID if it was a new session
      let finalSessionId = currentSessionId || sessionId;
      if (!currentSessionId && !sessionId && responseSessionId) {
        finalSessionId = responseSessionId;
        setCurrentSessionId(finalSessionId);
        setTimeout(() => {
          router.push(`/c/${finalSessionId}`);
        }, 100);
      }
      queryClient.invalidateQueries({ queryKey: ['sessions'] });

      // Replace streaming message with final message(s) - single setState to avoid intermediate states
      setMessages((prev) => {
        let updatedMessages = prev.filter(msg => msg.id !== "bot-streaming");
        
        if (response?.answers && Array.isArray(response.answers) && response.answers.length > 0) {
          response.answers.forEach((answer: any, index: number) => {
            let documentReferences: any[] = [];
            
            if (Array.isArray(response.document_references) && response.document_references[index]) {
              documentReferences = [withReferenceHtml(response.document_references[index])];
            } else if (answer.document_reference) {
              const answerDocRef = withReferenceHtml(answer.document_reference);
              documentReferences.push({
                ...answerDocRef,
                doc_id: answerDocRef.doc_id,
                file_name: answerDocRef.file_name,
                file_url: answerDocRef.file_url,
                chunks_count: 1,
                max_score: answer.score || 0.5,
                scores_str: answer.score ? answer.score.toFixed(2) : '0.50',
                pages: Array.isArray(answerDocRef.pages)
                  ? answerDocRef.pages
                  : (answerDocRef.page ? [answerDocRef.page] : []),
                page_display: formatPageDisplay(answerDocRef.pages, answerDocRef.page),
                html: answerDocRef.html || "",
              });
            } else if (answer.doc_id && answer.file_name) {
              documentReferences.push({
                doc_id: answer.doc_id,
                file_name: answer.file_name,
                file_url: `/v/${answer.doc_id}`,
                chunks_count: 1,
                max_score: answer.score || 0.5,
                scores_str: answer.score ? answer.score.toFixed(2) : '0.50',
                pages: Array.isArray(answer.pages) ? answer.pages : (answer.page ? [answer.page] : []),
                page_display: formatPageDisplay(answer.pages, answer.page),
                html: answer.html,
              });
            }

            const rawMessageContent =
              response.answers.length === 1
                ? (response.combined_answer || answer.text || "")
                : (answer.text || "");
            const messageContent = rawMessageContent;
            
            const botMsg: ChatMessage = {
              id: `bot-${Date.now()}-${index}`,
              sender: "bot",
              content: messageContent,
              timestamp: new Date().toISOString(),
              isTyping: false,
              answer: JSON.stringify({ text: answer.text, combined_answer: response.combined_answer, ...answer }),
              hasReferences: documentReferences.length > 0,
              references: [answer] as any,
              docId: answer.doc_id,
              fileName: answer.file_name,
              published_date: answer.published_date,
              documentReferences: documentReferences,
              suggestions: index === 0 ? responseSuggestions : undefined,
            };

            updatedMessages.push(botMsg);
          });
        } else if (response?.full_answer) {
          const documentReferences: any[] = [];
          if (response.full_answer.doc_id && response.full_answer.file_name) {
            documentReferences.push({
              doc_id: response.full_answer.doc_id,
              file_name: response.full_answer.file_name,
              file_url: `/v/${response.full_answer.doc_id}`,
              chunks_count: 1,
              max_score: response.full_answer.score || 0.5,
              pages: response.full_answer.pages || [],
              page_display: response.full_answer.page_display || "N/A",
              html: response.full_answer.html || "",
            });
          }

          const fullAnswerContent = response.combined_answer || response.full_answer.text || "";
          
          const botMsg: ChatMessage = {
            id: `bot-${Date.now()}`,
            sender: "bot",
            content: fullAnswerContent,
            timestamp: new Date().toISOString(),
            isTyping: false,
            answer: JSON.stringify({ ...response.full_answer, combined_answer: response.combined_answer }),
            hasReferences: documentReferences.length > 0,
            references: [response.full_answer] as any,
            docId: response.full_answer.doc_id,
            fileName: response.full_answer.file_name,
            published_date: response.full_answer.published_date,
            documentReferences: documentReferences,
            suggestions: responseSuggestions,
          };
          
          updatedMessages.push(botMsg);
        } else if (response?.data?.text) {
          const fallbackContent = response.combined_answer || response.data.text || "";
          if (fallbackContent) {
            const botMsg: ChatMessage = {
              id: `bot-${Date.now()}`,
              sender: "bot",
              content: fallbackContent,
              timestamp: new Date().toISOString(),
              isTyping: false,
              answer: JSON.stringify({
                text: response.data.text,
                combined_answer: response.combined_answer,
              }),
              hasReferences: Array.isArray(response.document_references) && response.document_references.length > 0,
              documentReferences: response.document_references || [],
              suggestions: responseSuggestions,
            };
            updatedMessages.push(botMsg);
          }
        } else if (response?.answer !== undefined) {
          const lastUserMessage = updatedMessages.filter((msg) => msg.sender === "user").pop();
          const transformedMessages = transformBackendMessage(response, lastUserMessage);
          const botMessages = transformedMessages
            .filter((msg) => msg.sender === "bot")
            .map((msg, index) => ({
              ...msg,
              isTyping: false,
              suggestions: index === 0 ? (responseSuggestions ?? msg.suggestions) : msg.suggestions,
            }));

          if (botMessages.length > 0) {
            updatedMessages.push(...botMessages);
          }
        }

        return updatedMessages;
      });
    });

    streaming.onError((error: any) => {
      if (streamTimeoutRef.current) {
        clearTimeout(streamTimeoutRef.current);
        streamTimeoutRef.current = null;
      }
      logger.error('chat', "Streaming error:", error);
      setMessages((prev) => {
        const withoutStreaming = prev.filter((msg) => msg.id !== "bot-streaming");
        const lastUserMessage = withoutStreaming.filter(msg => msg.sender === "user").pop();
        return withoutStreaming.filter(msg => msg !== lastUserMessage);
      });
      setUiError("Failed to send message. Please try again.");
    });
  }, [streaming, setMessages, setCurrentSessionId, router, queryClient, currentSessionId, sessionId]);

  const sendMessageMutation = useMutation({
    mutationFn: ({ text, formData, documentType, docId, activeSessionId }: { text: string; formData?: FormData | null; documentType?: string; docId?: string; activeSessionId: string | null }) =>
      askBot(activeSessionId, text, formData, documentType, docId),
    onSuccess: (data) => {
      setUiError(null);
      const backendMessages = data.body;
      if (backendMessages?.suggestions) {
        console.log('[FollowUp] Backend returned suggestions:', backendMessages.suggestions.length);
      } else {
        logger.warn('chat', '[FollowUp] No suggestions in backend response');
      }
      setMessages((prev: ChatMessage[]) => {
        const withoutTyping = prev.filter((msg) => msg.id !== "bot-streaming");
        const lastUserMessage = withoutTyping.filter(msg => msg.sender === "user").pop();
        const chatMessages = transformBackendMessage(
          backendMessages,
          lastUserMessage
        );
        const withoutLastUser = withoutTyping.filter(msg => msg !== lastUserMessage);
        return [...withoutLastUser, ...chatMessages];
      });
      // Update session ID if it was a new session
      if (!sessionId) {
        const sessionFromResponse = data.body.session;
        const sessionIdFromResponse = typeof sessionFromResponse === 'object' ? sessionFromResponse.id : sessionFromResponse;
        setCurrentSessionId(sessionIdFromResponse);
        // Small delay to ensure state updates before navigation
        setTimeout(() => {
          router.push(`/c/${sessionIdFromResponse}`);
        }, 100);
      }
      // Always invalidate session queries to refresh the session list with updated titles
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: () => {
      setMessages((prev) => {
        const withoutTyping = prev.filter((msg) => msg.id !== "bot-typing");
        const lastUserMessage = withoutTyping.filter(msg => msg.sender === "user").pop();
        return withoutTyping.filter(msg => msg !== lastUserMessage);
      });
      setUiError("Failed to send message. Please try again.");
    },
  });

  useEffect(() => {
    const loadSession = async () => {
      if (!sessionId || currentSessionId === sessionId) return;

      try {
        const data = await getChatSessionMessages(sessionId);
        const backendMessages = data?.body?.messages || [];
        const chatMessages: ChatMessage[] = backendMessages.flatMap(
          transformBackendMessage
        );
        setMessages(chatMessages);
        setIsChatStarted(chatMessages.length > 0);
        setCurrentSessionId(sessionId);
        // Scroll to bottom after messages are rendered
        setTimeout(() => scrollToBottom(true), 100);
      } catch (err: any) {
        logger.error('chat', "Error loading session:", err);
        if (err?.response?.status === 404) {
          clearChat();
          router.push("/c");
        } else {
          setMessages([]);
          setIsChatStarted(false);
          setCurrentSessionId(sessionId);
        }
      }
    };
    loadSession();
  }, [
    sessionId,
    currentSessionId,
    setMessages,
    setIsChatStarted,
    setCurrentSessionId,
    clearChat,
    router,
    scrollToBottom,
  ]);

  // Optimized streaming response handler
  const handleStopStreaming = useCallback(() => {
    if (streamControllerRef.current) {
      streamControllerRef.current.abort();
      streamControllerRef.current = null;
      // Clear the streaming safety timeout
      if (streamTimeoutRef.current) {
        clearTimeout(streamTimeoutRef.current);
        streamTimeoutRef.current = null;
      }
      // Also stop the UI streaming
      streaming.stopStreaming();
      // Finalize the streaming placeholder: if no text arrived yet, drop the
      // empty bubble entirely (otherwise it would show "Thinking..." forever,
      // since that indicator is keyed off empty content, not isTyping).
      setMessages((prev) => {
        const streamingMsg = prev.find((msg) => msg.id === "bot-streaming");
        if (!streamingMsg) return prev;

        if (!streamingMsg.content || !streamingMsg.content.trim()) {
          return prev.filter((msg) => msg.id !== "bot-streaming");
        }

        return prev.map((msg) => msg.id === "bot-streaming" ? { ...msg, isTyping: false } : msg);
      });
    }
  }, [streaming]);

  useEffect(() => {
    return () => {
      if (streamControllerRef.current) {
        streamControllerRef.current.abort();
      }
      streaming.stopStreaming();
    };
  }, [streaming]);

  const handleEditMessage = useCallback((newText: string, messageId: string) => {
    // Remove the message and its bot response to allow re-sending
    setMessages((prev) => {
      const idx = prev.findIndex(msg => msg.id === messageId);
      if (idx === -1) return prev;
      // Keep messages before this user message
      return prev.slice(0, idx);
    });
    // Focus on input and set the text using custom event
    window.dispatchEvent(new CustomEvent('editMessage', { detail: newText }));
  }, []);

  const handleStreamingResponse = useCallback((
    activeSessionId: string | null,
    text: string,
    documentType?: string,
    docId?: string
  ) => {
    // Start the optimized streaming
    streaming.startStreaming();

    return streamBotResponse(
      activeSessionId,
      text,
      documentType,
      docId,
      (chunk: string) => {
        // Add chunk to the buffer - the hook will batch updates
        streaming.addChunk(chunk);
      },
      async (response: any) => {
        // Complete the streaming
        streaming.completeStreaming(response);
        streamControllerRef.current = null;
      },
      (error: any) => {
        streaming.errorStreaming(error);
        streamControllerRef.current = null;
      }
    );
  }, [streaming]);

  const handleSendMessage = useCallback(async (
    text: string,
    voiceBlob?: Blob,
    voiceDuration?: number,
    documentType?: string,
    docId?: string
  ): Promise<void> => {
    // If a response is being streamed, abort it and let the new one through
    if (streamControllerRef.current) {
      streamControllerRef.current.abort();
      streamControllerRef.current = null;
      streaming.stopStreaming();
      setMessages((prev) => {
        const withoutStreaming = prev.filter((msg) => msg.id !== "bot-streaming");
        const lastUserMessage = withoutStreaming.filter(msg => msg.sender === "user").pop();
        return withoutStreaming.filter(msg => msg !== lastUserMessage);
      });
      if (streamTimeoutRef.current) {
        clearTimeout(streamTimeoutRef.current);
        streamTimeoutRef.current = null;
      }
    }

    setUiError(null);
    // Always update the refs, even if docId is undefined (for "All" queries).
    activeDocumentTypeRef.current = documentType;
    activeDocIdRef.current = docId;

    // Use currentSessionId if available, otherwise use sessionId from URL.
    const activeSessionId = currentSessionId || sessionId;
    if (activeSessionId && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("chat-session-activity", {
          detail: { sessionId: activeSessionId },
        }),
      );
    }

    const timestamp = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    const newUserMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      content: text,
      timestamp,
      voiceBlob,
      isVoice: !!voiceBlob,
      voiceDuration: voiceDuration || 0,
    };

    // Create streaming bot message placeholder
    const streamingBotMessage: ChatMessage = {
      id: "bot-streaming",
      sender: "bot",
      content: "",
      timestamp,
      isTyping: true,
      answer: JSON.stringify({ answers: [{ text: "" }] }),
    };

    setMessages((prev) => [...prev, newUserMessage, streamingBotMessage]);
    setIsChatStarted(true);

    // For voice: local timeout cleared in finally (voice is awaited).
    // For streaming: timeout stored in ref, cleared by onComplete/onError callbacks.
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    if (voiceBlob) {
      timeoutId = setTimeout(() => {
        setMessages((prev) => prev.map(msg => msg.id === "bot-streaming" ? { ...msg, isTyping: false } : msg));
      }, 60000); // 60 second timeout for voice
    } else {
      if (streamTimeoutRef.current) clearTimeout(streamTimeoutRef.current);
      streamTimeoutRef.current = setTimeout(() => {
        setMessages((prev) => prev.map(msg => msg.id === "bot-streaming" ? { ...msg, isTyping: false } : msg));
      }, 60000); // 60 second timeout for streaming — cleared by onComplete/onError
    }

    try {
      if (voiceBlob) {
        // For voice messages, still use the regular API for now
        const formData = new FormData();
        formData.append("question", text);
        formData.append("input_type", "voice");
        formData.append("voice_file", voiceBlob);
        if (documentType) {
          formData.append("file_type", documentType);
        }
        if (docId) {
          formData.append("doc_id", docId);
        }

        const data = await sendMessageMutation.mutateAsync({ text, formData, documentType, docId, activeSessionId });
        const backendMessages = data.body;
        setMessages((prev: ChatMessage[]) => {
          const withoutStreaming = prev.filter((msg) => msg.id !== "bot-streaming");
          const lastUserMessage = withoutStreaming.filter(msg => msg.sender === "user").pop();
          const chatMessages = transformBackendMessage(
            backendMessages,
            lastUserMessage
          );
          const withoutLastUser = withoutStreaming.filter(msg => msg !== lastUserMessage);
          return [...withoutLastUser, ...chatMessages];
        });
      } else {
        // Start optimized streaming for text messages (any prior stream was aborted above)
        streamControllerRef.current = handleStreamingResponse(activeSessionId, text, documentType, docId);
      }
    } catch (error: any) {
      if (streamTimeoutRef.current) {
        clearTimeout(streamTimeoutRef.current);
        streamTimeoutRef.current = null;
      }
      setMessages((prev) => {
        const withoutStreaming = prev.filter((msg) => msg.id !== "bot-streaming");
        const lastUserMessage = withoutStreaming.filter(msg => msg.sender === "user").pop();
        return withoutStreaming.filter(msg => msg !== lastUserMessage);
      });
      
      if (isTimeoutError(error)) {
        setUiError("The request timed out. Our AI service may be busy — please try again.");
      } else if (isNetworkError(error)) {
        setUiError("Unable to reach the server. Check your internet connection.");
      } else if (voiceBlob) {
        const backendErrorMessage =
          error?.response?.data?.result_message ||
          error?.response?.data?.message ||
          error?.response?.data?.error;
        const errorMessage =
          backendErrorMessage ||
          (error?.response?.status === 503
            ? "Voice transcription is temporarily unavailable. Please try again later or use text input."
            : "Failed to process voice message. Please try again.");
        setUiError(errorMessage);
      } else {
        setUiError("Failed to send message. Please try again.");
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId); // only clears the voice timeout
    }
  }, [currentSessionId, sessionId, setMessages, setIsChatStarted, setCurrentSessionId, router, queryClient, handleStreamingResponse, sendMessageMutation, streaming]);

  useEffect(() => {
    if (!isChatStarted) {
      return;
    }

    maybeScrollToBottom();
  }, [isChatStarted, lastMessageSignature, maybeScrollToBottom]);

  // Memoize message grouping to avoid recalculating on every render
  const groupedMessages: Array<{ user: ChatMessage; bots: ChatMessage[] }> = useMemo(() => {
    const groups: Array<{ user: ChatMessage; bots: ChatMessage[] }> = [];
    let i = 0;
    while (i < messages.length) {
      if (messages[i].sender === "user") {
        const user = messages[i];
        const bots: ChatMessage[] = [];
        let j = i + 1;
        while (j < messages.length && messages[j].sender === "bot") {
          bots.push(messages[j]);
          j++;
        }
        groups.push({ user, bots });
        i = j;
      } else {
        i++;
      }
    }
    return groups;
  }, [messages]);

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden md:pt-0">
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-16 left-[14%] h-44 w-44 rounded-full bg-primary/5 blur-3xl" />
        <div className="absolute top-12 right-[12%] h-32 w-32 rounded-full bg-chart-2/5 blur-3xl" />
      </div>

      <div className="block md:hidden h-16"></div>
      {!isChatStarted && (
        <div className="flex flex-1 items-center justify-center px-4 py-5 sm:px-6 sm:py-8">
          <div className="mx-auto w-full max-w-[46rem]">
            <div className="relative overflow-hidden rounded-[2rem] px-5 py-7 text-center sm:px-8 sm:py-9">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary/8 via-primary/4 to-transparent" />
              <div className="relative">
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/6 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary/85">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  AMK Internal Knowledge
                </div>

                <h1 className="mx-auto max-w-3xl bg-gradient-to-r from-primary via-chart-2 to-primary bg-clip-text text-[2.2rem] font-semibold tracking-tight text-transparent sm:text-[2.8rem] lg:text-[3.15rem]">
                  Welcome to DocBot
                </h1>
                <p className="mx-auto mt-3 max-w-2xl text-sm font-medium leading-7 text-muted-foreground sm:text-[15px]">
                  The AI assistant for AMK internal knowledge. Ask clear questions, reference specific documents, and get grounded responses with sources.
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <div className="surface-soft flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground sm:text-sm">
                    <FileText className="h-4 w-4 text-primary" />
                    Document Search
                  </div>
                  <div className="surface-soft flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground sm:text-sm">
                    <MessageCircle className="h-4 w-4 text-chart-2" />
                    Smart Q&A
                  </div>
                  <div className="surface-soft flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground sm:text-sm">
                    <Lightbulb className="h-4 w-4 text-amber-500" />
                    Follow-up Suggestions
                  </div>
                </div>
              </div>

              <div className="relative mx-auto mt-7 w-full max-w-[38rem]">
                <ChatInput onSendMessage={handleSendMessage} isLoading={isBotTyping} onStop={handleStopStreaming} />
              </div>
              <div
                role="note"
                data-disclaimer="true"
                className="text-muted-foreground/70 mt-1 text-center text-[11px]"
              >
                DocBot can make mistakes. Check important info.
              </div>

              {uiError && (
                <div className="mx-auto mt-4 max-w-2xl rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2 text-sm text-destructive">
                  {uiError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isChatStarted && (
        <>
          <ScrollArea
            ref={messageListRef}
            direction="vertical"
            containerClassName="min-w-0 flex-1"
            className="h-full"
            smoothWheel={false}
            smooth={true}
          >
            <div className="mx-auto w-full max-w-[74rem] space-y-4 px-3 py-4 sm:px-4 sm:py-5 md:px-5 md:py-6">
              {groupedMessages.map(({ user, bots }) => (
                <React.Fragment key={user.id}>
                  <MessageCard
                    message={user}
                    hasDownloadPrivilege={hasDownloadPrivilege}
                    onEdit={handleEditMessage}
                    isProcessing={isBotTyping}
                  />
                  {bots.map((botMessage) => (
                    <MessageCard
                      key={botMessage.id}
                      message={botMessage}
                      hasDownloadPrivilege={hasDownloadPrivilege}
                      onSuggestionClick={(suggestion) => handleSendMessage(suggestion, undefined, undefined, activeDocumentTypeRef.current, activeDocIdRef.current)}
                      originalQuestion={user.content}
                      isProcessing={isBotTyping}
                    />
                  ))}
                </React.Fragment>
              ))}
              <div className="h-4" />
            </div>
          </ScrollArea>

          {!isNearBottom && (
            <div className="pointer-events-none absolute inset-x-0 bottom-28 z-20 flex justify-center px-4">
              <button
                type="button"
                onClick={() => scrollToBottom()}
                className="pointer-events-auto surface-panel inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1.5 text-[11px] font-semibold text-foreground shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:text-primary"
              >
                <ArrowDown className="h-3 w-3" />
                Latest
              </button>
            </div>
          )}

          <div className="sticky bottom-0 z-10 border-t border-border/40 pt-1.5">
            <div className="mx-auto w-full max-w-[42rem] px-2.5 pb-0 sm:px-4 md:px-5">
              {uiError && (
                <div className="mb-2 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2 text-sm text-destructive">
                  {uiError}
                </div>
              )}
              <ChatInput
                onSendMessage={handleSendMessage}
                isLoading={isBotTyping}
                onStop={handleStopStreaming}
              />
              <div
                role="note"
                data-disclaimer="true"
                className="text-muted-foreground/70 mt-0.5 text-center text-[11px]"
              >
                DocBot can make mistakes. Check important info.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
