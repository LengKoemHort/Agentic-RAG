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

import ScrollArea from "@/components/ui/scroll-area";
import { useUser } from "@/context/UserContext";
import { useAudioPlayer, formatAudioTime } from "@/hooks/useAudioPlayer";
import { getContentLanguage, getKhmerFontClass } from "@/lib/language";

interface MessageCardProps {
  message: ChatMessage;
  hasDownloadPrivilege?: boolean;
  onSuggestionClick?: (suggestion: string) => void;
  onEdit?: (newText: string, messageId: string) => void;
  originalQuestion?: string;
}

function stripDocumentPrefix(text: string): string {
  if (!text) return text;
  
  const regex = /^\s*\(@([^)]+)\)\s*\|\s*(.+)$/;
  const match = text.trim().match(regex);
  return match ? match[2].trim() : text;
}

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
  return text
    .replace(/^(\s*)(?:[-+*]\s+)+/gm, "$1- ")
    .replace(/^(\s*)[\u2022\u25E6\u25AA](\s+)/gm, "$1- ");
};

const normalizeHeadingMarkers = (text: string): string => {
  if (!text) return text;
  return text.replace(/^\s*\*{2,}\s*(.+?)\s*\*{2,}\s*$/gm, "### $1");
};

const processContent = (content: unknown) => {
  const safeContent = normalizeContent(content);
  const contentLanguage = getContentLanguage(safeContent);
  const khmerFontClass = getKhmerFontClass(safeContent);

  if (safeContent.includes('<table') || safeContent.includes('<ul') || safeContent.includes('<ol') || 
      safeContent.includes('<strong>') || safeContent.includes('<h1') || safeContent.includes('<h2')) {
    return (
      <ScrollArea
        direction="horizontal"
        containerClassName="max-w-full"
        className={`formatted-html-content pb-2 ${khmerFontClass}`}
        lang={contentLanguage}
      >
        <div lang={contentLanguage} dangerouslySetInnerHTML={{ __html: safeContent }} />
      </ScrollArea>
    );
  }

  const decodedContent = safeContent
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");

  const normalizedContent = normalizeHeadingMarkers(
    normalizeListMarkersForDisplay(decodedContent)
  );

  return (
    <div className={`markdown-content ${khmerFontClass}`} lang={contentLanguage}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ ...props }) => (
            <a
              {...props}
              className="text-primary hover:underline cursor-pointer transition-colors duration-200"
              target={props.href?.startsWith('http') ? '_blank' : undefined}
              rel={props.href?.startsWith('http') ? 'noopener noreferrer' : undefined}
            />
          ),
          img: ({ src, alt, ...props }) => {
            if (!src) return null;
            return <img src={src} alt={alt || ''} {...props} className="max-w-full h-auto rounded-lg shadow-sm" />;
          },
          p: ({ ...props }) => <p {...props} className="mb-3 last:mb-0 leading-relaxed" />,
          table: ({ ...props }) => (
            <ScrollArea
              direction="horizontal"
              containerClassName="my-3 rounded-xl border border-gray-200/50 shadow-lg backdrop-blur-sm dark:border-gray-700/50"
              className="pb-2"
            >
              <table className="min-w-full border-collapse" {...props} />
            </ScrollArea>
          ),
          thead: ({ ...props }) => (
            <thead className="bg-gray-100 dark:bg-gray-800" {...props} />
          ),
          th: ({ ...props }) => (
            <th className="border-b border-gray-200 dark:border-gray-700 px-4 py-3 text-left font-bold text-primary text-sm" {...props} />
          ),
          td: ({ ...props }) => (
            <td className="border-b border-gray-100 dark:border-gray-800 px-4 py-3 dark:text-gray-200 text-sm" {...props} />
          ),
          tr: ({ ...props }) => (
            <tr className="hover:bg-gray-50 dark:hover:bg-gray-800/50" {...props} />
          ),
          li: ({ children, ...props }) => {
            const hasBoldContent = React.Children.toArray(children).some(
              (child) => React.isValidElement(child) && child.type === "strong"
            );

            return (
              <li {...props} className="list-none my-1">
                <span className="mr-1 inline-block min-w-3 align-middle text-lg font-semibold leading-none text-primary">
                  {hasBoldContent ? "• " : "- "}
                </span>
                <span>{children}</span>
              </li>
            );
          },
          h1: ({ ...props }) => (
            <h1 {...props} className="mb-3 mt-5 text-xl font-bold text-primary sm:text-2xl" />
          ),
          h2: ({ ...props }) => (
            <h2 {...props} className="mb-2.5 mt-4 text-lg font-bold text-primary sm:text-xl" />
          ),
          h3: ({ ...props }) => (
            <h3 {...props} className="mt-3.5 mb-2 flex items-center gap-2 text-base font-semibold text-primary sm:text-lg" />
          ),
          h4: ({ ...props }) => (
            <h4 {...props} className="mt-3 mb-1.5 text-sm font-semibold text-primary/90 sm:text-base" />
          ),
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
};

function MessageCard({ message, hasDownloadPrivilege, onSuggestionClick, onEdit, originalQuestion }: MessageCardProps) {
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
        console.error("Error loading feedback state:", e);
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

    const feedbackData = {
      message_id: message.id,
      question: originalQuestion || message.content || "",
      answer: displayedText,
      feedback_type: "negative",
      feedback: feedbackText,
      timestamp: new Date().toISOString(),
      user_name: user ? `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.username || "Unknown" : "Unknown",
      user_email: user?.email || "Unknown",
    };

    const existingFeedback = JSON.parse(localStorage.getItem("user_feedback") || "[]");
    existingFeedback.push(feedbackData);
    localStorage.setItem("user_feedback", JSON.stringify(existingFeedback));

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
                if (onEdit && message.content) {
                  onEdit(message.content, message.id);
                }
              }}
              className="rounded-lg border border-gray-200/50 bg-white/80 p-1.5 text-gray-500 shadow-md backdrop-blur-sm transition-all duration-200 hover:scale-110 hover:bg-white hover:text-primary dark:border-gray-700/50 dark:bg-gray-800/80 dark:text-gray-400 dark:hover:bg-gray-700"
              title="Edit message"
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
          className={`flex w-full min-w-0 flex-col ${
            isBotMessage ? "max-w-full" : "max-w-[86%] sm:max-w-[76%]"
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
            <div className={`relative ${isBotMessage && !message.isVoice ? "px-0 py-0.5" : "p-3 sm:p-4"}`}>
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
                    <div className="text-sm leading-6 sm:text-[15px]">
                      {processContent(displayedText)}
                    </div>
                  ) : (
                    <div className="text-sm leading-6 sm:text-[15px]">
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
                <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-white/20 pt-2">
                  <span className="text-xs text-primary-foreground/70">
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
              {message.documentReferences.map((docRef, index) => (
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
                </div>
              ))}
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
                className={`cursor-pointer rounded-lg bg-primary/5 px-3 py-2 text-sm text-primary transition-colors hover:bg-primary/10 dark:bg-primary/10 dark:hover:bg-primary/20 ${getKhmerFontClass(suggestion)}`}
                onClick={() => onSuggestionClick && onSuggestionClick(suggestion)}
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

