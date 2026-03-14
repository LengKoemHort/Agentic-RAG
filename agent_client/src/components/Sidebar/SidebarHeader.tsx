"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export default function SidebarHeader({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-end w-full">
      {open ? (
        <button
          onClick={() => setOpen(false)}
          className="group rounded-md bg-muted/55 p-1.5 text-foreground/70 transition-all duration-150 hover:bg-primary/10 hover:text-primary"
          title="Collapse sidebar"
        >
          <ChevronLeft size={14} className="transition-transform group-hover:-translate-x-0.5" />
        </button>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="group rounded-md bg-muted/55 p-1.5 text-foreground/70 transition-all duration-150 hover:bg-primary/10 hover:text-primary"
          title="Expand sidebar"
        >
          <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
        </button>
      )}
    </div>
  );
}
