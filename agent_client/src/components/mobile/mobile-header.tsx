"use client";

import UserProfile from "../Header/UserProfile";
import { PanelRight } from "lucide-react";
import Image from "next/image";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function MobileHeader({
  sidebarOpen,
  setSidebarOpen,
}: {
  sidebarOpen: boolean;
  setSidebarOpen: (v: boolean) => void;
}) {
  return (
    <div className="fixed top-0 z-30 flex w-full items-center justify-between border-b border-border/60 bg-base/90 px-4 py-3 text-foreground backdrop-blur-xl md:hidden">
      {!sidebarOpen && (
        <button
          className="tooltip tooltip-bottom z-20 flex items-center rounded-xl p-2 text-foreground transition hover:bg-primary/10 hover:text-primary"
          onClick={() => setSidebarOpen(true)}
          role="button"
          aria-label="Open sidebar"
        >
          <PanelRight />
        </button>
      )}

      <Image
        height={34}
        width={48}
        sizes="48px"
        src="/amk_logo.svg"
        alt="amk-logo"
        loading="eager"
        className="h-auto w-12"
      />

      <div className="min-w-[40px] flex justify-end gap-2">
        <ThemeToggle />
        <UserProfile />
      </div>
    </div>
  );
}
