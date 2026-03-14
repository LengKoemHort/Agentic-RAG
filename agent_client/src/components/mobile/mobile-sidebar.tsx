"use client";
import React from "react";
import Sidebar from "@/components/Sidebar/Sidebar";

interface MobileSidebarProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  isMobile: boolean;
}

export default function MobileSidebar({
  open,
  setOpen,
  isMobile,
}: MobileSidebarProps) {
  if (!isMobile || !open) return null;

  return (
    <>
      <div className="fixed top-0 left-0 h-full w-[280px] z-50 transform transition-transform duration-300 translate-x-0 border-r border-border/60 bg-sidebar/95 backdrop-blur-xl">
        <Sidebar open={open} setOpen={setOpen} isMobile />
      </div>

      <div
        className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[2px]"
        onClick={() => setOpen(false)}
      />
    </>
  );
}
