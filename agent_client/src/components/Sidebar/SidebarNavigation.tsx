"use client";

import { Bot, Folder, MessageSquare } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { useChatContext } from "@/context/ChatContext";

export default function SidebarNavigation({
  minimized = false,
}: {
  minimized?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const handleChatbotClick = (e: React.MouseEvent) => {
    e.preventDefault();
    // Always start a new chat when clicking "Chatbot" - like xAI Grok
    router.push("/c");
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        onClick={handleChatbotClick}
        className={`flex items-center gap-2 rounded-lg font-bold transition-all duration-200 transform hover:bg-primary hover:text-white cursor-pointer
          ${
            pathname === "/c" || pathname.startsWith("/c/")
              ? "bg-primary/10 text-primary"
              : "bg-[#D9D9D9] text-black"
          }
          ${minimized ? "p-2 justify-center" : "p-3 pl-5 justify-start"}
        `}
      >
        {minimized ? (
          <Bot />
        ) : (
          <>
            <Bot />
            Chatbot
          </>
        )}
      </div>
      <Link
        href="/d"
        className={`flex items-center gap-2 rounded-lg font-bold transition-all duration-200 transform hover:bg-primary hover:text-white 
          ${
            pathname === "/d"
              ? "bg-primary/10 text-primary"
              : "bg-[#D9D9D9] text-black"
          }
          ${minimized ? "p-2 justify-center" : "p-3 pl-5 justify-start"}
        `}
      >
        {minimized ? (
          <Folder />
        ) : (
          <>
            <Folder />
            Document
          </>
        )}
      </Link>
      <Link
        href="/feedback"
        className={`flex items-center gap-2 rounded-lg font-bold transition-all duration-200 transform hover:bg-primary hover:text-white 
          ${
            pathname === "/feedback"
              ? "bg-primary/10 text-primary"
              : "bg-[#D9D9D9] text-black"
          }
          ${minimized ? "p-2 justify-center" : "p-3 pl-5 justify-start"}
        `}
      >
        {minimized ? (
          <MessageSquare />
        ) : (
          <>
            <MessageSquare />
            Feedback
          </>
        )}
      </Link>
    </div>
  );
}
