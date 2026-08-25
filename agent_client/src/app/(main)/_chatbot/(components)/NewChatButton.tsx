"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { LucideMessageSquareText } from "lucide-react";
import { createNewChatSession } from "@/services/chats/chat.service";
import { useQueryClient } from "@tanstack/react-query";
import { logger } from "@/lib/logger";

export default function SidebarNewChatButton({
  minimized,
}: {
  minimized?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);

  const handleNewChat = async () => {
    if (loading) return;

    setLoading(true);
    try {
      const newSession = await createNewChatSession();
      // Invalidate session queries to refresh the session list
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      router.push(`/c/${newSession.id}`);
    } catch (error: unknown) {
      logger.error('new-chat', "Failed to create new chat:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={handleNewChat}
      className={`flex flex-row gap-2 rounded-lg transition-all duration-200 ease-in-out cursor-pointer hover:bg-primary hover:text-white transform items-center
      ${
        minimized
          ? "py-2 justify-center tooltip tooltip-right z-100"
          : "p-2 justify-start"
      } ${loading ? "opacity-50 pointer-events-none" : ""}`}
    >
      <span className="material-symbols-outlined">
        <LucideMessageSquareText />
      </span>
      {!minimized && "New chat"}
    </div>
  );
}
