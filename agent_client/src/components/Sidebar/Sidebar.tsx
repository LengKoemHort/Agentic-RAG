import SidebarHeader from "./SidebarHeader";
import SidebarHistory from "./SidebarHistory";
import SidebarTool from "./SidebarTool";
import UserProfile from "../Header/UserProfile";
import { ThemeToggle } from "@/components/ThemeToggle";
import ScrollArea from "@/components/ui/scroll-area";
import React from "react";
import Image from "next/image";

export default function Sidebar({
  open,
  setOpen,
  isMobile = false,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  isMobile?: boolean;
}) {
  if (isMobile && !open) {
    return null;
  }

  return (
    <div
      className={`
        sticky top-0 z-10 flex h-full flex-col self-start transition-all duration-300
        ${
          open
            ? "w-[var(--app-sidebar-open-width)] gap-2.5 px-2.5 py-2.5"
            : "w-[var(--app-sidebar-closed-width)] items-center gap-2 p-2"
        }
      `}
    >
      <div className="flex justify-center">
        <div className={`relative ${open ? "h-12 w-12" : "h-9 w-9"}`}>
          <Image
            alt="logo"
            loading="eager"
            fill
            decoding="async"
            className="object-contain"
            src="/amk_logo.svg"
          />
        </div>
      </div>

      <ScrollArea
        direction="vertical"
        containerClassName="mt-2 min-h-0 flex-1"
        className={open ? "pr-0.5" : ""}
      >
        <div className={`flex min-h-full flex-col ${open ? "gap-2.5" : "gap-2"}`}>
          <div className="flex flex-col gap-1.5">
            <SidebarHeader open={open} setOpen={setOpen} />
            <SidebarTool minimized={!open} />
          </div>
          {open && (
            <div className="flex min-h-0 flex-col rounded-lg bg-sidebar/24 p-0.5">
              <SidebarHistory />
            </div>
          )}
          {!open && <div className="flex-1" />}
        </div>
      </ScrollArea>

      <div
        className={`mt-1 flex items-center gap-2 border-t border-border/60 ${
          open ? "px-1 py-2" : "justify-center py-2"
        }`}
      >
        <ThemeToggle />
        {open && <div className="flex-1" />}
        <UserProfile />
      </div>
    </div>
  );
}
