"use client";

import { Archive, Bot, Folder, LayoutDashboard, MessageSquare, Search, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useState } from "react";
import SearchModalWrapper from "@/app/(main)/_document-management/(components)/search-modal-wrapper";
import { createNewChatSession } from "@/services/chats/chat.service";
import { logger } from "@/lib/logger";
import { useUser } from "@/context/UserContext";
import { isSuperAdmin, hasAdminPrivilege } from "@/services/users/user-helper";

export default function SidebarTool({
  minimized = false,
}: {
  minimized?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useUser();
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [isCreatingChat, setIsCreatingChat] = useState(false);

  const isChatbotActive = pathname === "/c" || pathname.startsWith("/c/");
  const isDocumentActive = pathname === "/d" || pathname === "/d/upload";
  const isArchiveActive = pathname === "/d/archive";
  const isFeedbackActive = pathname === "/feedback";
  const isDashboardActive = pathname === "/dashboard";
  // Feedback: Admin or SuperAdmin. Dashboard: SuperAdmin only.
  const showFeedbackNav = hasAdminPrivilege(user);
  const showDashboardNav = isSuperAdmin(user);

  const handleNewChat = async () => {
    if (isCreatingChat) return;
    
    setIsCreatingChat(true);
    try {
      const newSession = await createNewChatSession();
      router.push(`/c/${newSession.id}`);
    } catch (error) {
      logger.error('sidebar-tool', "Failed to create new chat:", error);
      router.push("/c");
    } finally {
      setIsCreatingChat(false);
    }
  };

  const navItems = [
    { href: "/c", icon: Bot, label: "Chatbot", isActive: isChatbotActive },
    { href: "/d", icon: Folder, label: "Document", isActive: isDocumentActive },
    { href: "/d/archive", icon: Archive, label: "Archive", isActive: isArchiveActive },
    ...(showFeedbackNav
      ? [{ href: "/feedback", icon: MessageSquare, label: "Feedback", isActive: isFeedbackActive }]
      : []),
    ...(showDashboardNav
      ? [{ href: "/dashboard", icon: LayoutDashboard, label: "Dashboard", isActive: isDashboardActive }]
      : []),
  ];

  const MenuButton = ({ 
    onClick, 
    icon: Icon, 
    label, 
    isActive, 
    isPrimary = false,
    isLoading = false 
  }: { 
    onClick?: () => void; 
    icon: React.ElementType; 
    label: string; 
    isActive?: boolean; 
    isPrimary?: boolean;
    isLoading?: boolean;
  }) => (
    <div
      onClick={onClick}
      className={`
        group flex cursor-pointer items-center rounded-lg transition-colors duration-150
        ${minimized ? "justify-center p-2.5" : "gap-3 px-3 py-2.5"}
        ${isPrimary 
          ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/92" 
          : isActive
            ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/92"
            : "text-base-content/70 hover:bg-primary/10 hover:text-base-content"
        }
        ${isLoading ? "opacity-50 pointer-events-none" : ""}
      `}
    >
      <div className={`
        transition-transform duration-150
        ${isPrimary || isActive ? "text-primary-foreground" : ""}
        ${minimized ? "" : "group-hover:translate-x-0.5"}
      `}>
        {isLoading ? (
          <span className="loading loading-spinner loading-sm"></span>
        ) : (
          <Icon size={18} strokeWidth={isActive || isPrimary ? 2 : 1.9} />
        )}
      </div>
      {!minimized && (
        <span
          className={`text-sm font-medium ${
            isPrimary || isActive ? "text-primary-foreground" : ""
          }`}
        >
          {label}
        </span>
      )}
    </div>
  );

  return (
    <>
      <div className="flex flex-col gap-0.5">
        <MenuButton 
          onClick={handleNewChat} 
          icon={Plus} 
          label="New Chat" 
          isPrimary 
          isLoading={isCreatingChat}
        />

        <MenuButton 
          onClick={() => setShowSearchModal(true)} 
          icon={Search} 
          label="Search" 
        />

        {navItems.map((item) => (
          <Link key={item.href} href={item.href}>
            <MenuButton 
              icon={item.icon} 
              label={item.label} 
              isActive={item.isActive}
            />
          </Link>
        ))}
      </div>
      <SearchModalWrapper
        isOpen={showSearchModal}
        onClose={() => setShowSearchModal(false)}
      />
    </>
  );
}
