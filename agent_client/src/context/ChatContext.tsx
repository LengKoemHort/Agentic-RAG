"use client";

import React, { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { ChatMessage } from "@/types/message-type";
import { logger } from "@/lib/logger";
interface ChatContextType {
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  isChatStarted: boolean;
  setIsChatStarted: React.Dispatch<React.SetStateAction<boolean>>;
  currentSessionId: string | null;
  setCurrentSessionId: React.Dispatch<React.SetStateAction<string | null>>;
  clearChat: () => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export const useChatContext = () => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error("useChatContext must be used within ChatProvider");
  }
  return context;
};

interface ChatProviderProps {
  children: ReactNode;
}

export const ChatProvider: React.FC<ChatProviderProps> = ({ children }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isChatStarted, setIsChatStarted] = useState(false);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const savedMessages = localStorage.getItem('chatMessages');
      const savedSessionId = localStorage.getItem('currentSessionId');
      const savedIsChatStarted = localStorage.getItem('isChatStarted');
      
      if (savedMessages) {
        const parsedMessages = JSON.parse(savedMessages) as ChatMessage[];
        // Ensure all necessary properties are present, preserving documentReferences and suggestions data
        const validatedMessages = parsedMessages.map(msg => ({
          ...msg,
          documentReferences: msg.documentReferences || undefined,
          hasReferences: msg.hasReferences ?? (!!msg.documentReferences && msg.documentReferences.length > 0),
          suggestions: msg.suggestions || undefined,
        }));
        setMessages(validatedMessages);
      }
      if (savedSessionId) {
        setCurrentSessionId(savedSessionId);
      }
      if (savedIsChatStarted) {
        setIsChatStarted(JSON.parse(savedIsChatStarted));
      }
    } catch (error) {
      logger.error('chat-context', "Failed to load chat data from localStorage:", error);
    }
    setIsHydrated(true);
  }, []);

  // Save messages to localStorage whenever they change
  useEffect(() => {
    if (isHydrated) {
      try {
        // Clean messages before saving (remove non-serializable properties like Blob)
        const messagesToSave = messages.map(msg => {
          const { voiceBlob, ...serializableMsg } = msg;
          return serializableMsg;
        });
        localStorage.setItem('chatMessages', JSON.stringify(messagesToSave));
      } catch (error) {
        logger.error('chat-context', "Failed to save messages to localStorage:", error);
      }
    }
  }, [messages, isHydrated]);

  // Save session ID to localStorage whenever it changes
  useEffect(() => {
    if (isHydrated) {
      try {
        if (currentSessionId) {
          localStorage.setItem('currentSessionId', currentSessionId);
        } else {
          localStorage.removeItem('currentSessionId');
        }
      } catch (error) {
        logger.error('chat-context', "Failed to save session ID to localStorage:", error);
      }
    }
  }, [currentSessionId, isHydrated]);

  // Save chat started state to localStorage
  useEffect(() => {
    if (isHydrated) {
      try {
        localStorage.setItem('isChatStarted', JSON.stringify(isChatStarted));
      } catch (error) {
        logger.error('chat-context', "Failed to save chat started state to localStorage:", error);
      }
    }
  }, [isChatStarted, isHydrated]);

  const clearChat = () => {
    setMessages([]);
    setIsChatStarted(false);
    setCurrentSessionId(null);
    try {
      localStorage.removeItem('chatMessages');
      localStorage.removeItem('currentSessionId');
      localStorage.removeItem('isChatStarted');
    } catch (error) {
      logger.error('chat-context', "Failed to clear localStorage:", error);
    }
  };

  return (
    <ChatContext.Provider
      value={{
        messages,
        setMessages,
        isChatStarted,
        setIsChatStarted,
        currentSessionId,
        setCurrentSessionId,
        clearChat,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};