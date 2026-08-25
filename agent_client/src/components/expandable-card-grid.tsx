"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ExpandableCardItem {
  id: string | number;
  title: string;
  subtitle?: string;
  /** Small badge number shown top-right (e.g. document count) */
  count?: number;
  /** Absolute URL or Next.js public path to a background image */
  image?: string;
  /** Tailwind bg-* class used when no image is supplied */
  accentColor?: string;
  icon?: React.ReactNode;
  onClick?: () => void;
}

interface ExpandableCardGridProps {
  items: ExpandableCardItem[];
  /**
   * Tailwind height class applied to every card.
   * Default: "h-48"
   */
  cardHeight?: string;
  className?: string;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ExpandableCardGrid({
  items,
  cardHeight = "h-48",
  className,
}: ExpandableCardGridProps) {
  const [activeId, setActiveId] = useState<string | number | null>(null);

  return (
    /**
     * Layout strategy:
     *
     * Mobile (< md)  →  CSS Grid  →  auto-fit / minmax(280px, 1fr)
     *   Cards wrap to new rows automatically as the viewport shrinks.
     *   flex-direction is implicitly "column" because each row holds only
     *   as many cards as minmax allows.
     *
     * Desktop (≥ md)  →  Flexbox row
     *   Cards share the row width via `flex` property.
     *   The hovered/active card smoothly expands (flex: 2.5) while others
     *   shrink (flex: 1). Transition is on `flex` via transition-all.
     */
    <div
      className={cn(
        // Mobile: auto-fit grid wraps cards to new rows
        "grid gap-3",
        "grid-cols-[repeat(auto-fit,minmax(280px,1fr))]",
        // Desktop: switch to flex row for horizontal expand
        "md:flex md:flex-row md:gap-2.5",
        className,
      )}
    >
      {items.map((item) => {
        const isActive = activeId === item.id;

        return (
          <div
            key={item.id}
            // Desktop expand: flex value is driven by JS state for smooth CSS transition
            style={{ flex: isActive ? 2.5 : 1 }}
            onMouseEnter={() => setActiveId(item.id)}
            onMouseLeave={() => setActiveId(null)}
            onClick={() => {
              setActiveId((prev) => (prev === item.id ? null : item.id));
              item.onClick?.();
            }}
            className={cn(
              "group relative overflow-hidden rounded-2xl cursor-pointer select-none",
              // Fixed height applies on all breakpoints
              cardHeight,
              // Flex transition (desktop only; ignored in grid mode)
              "transition-all duration-500 ease-in-out",
              // min-w-0 prevents flex children from blowing out the row
              "min-w-0",
              // Fallback background colour when no image provided
              item.accentColor ?? "bg-indigo-500",
            )}
          >
            {/* ── Background image ─────────────────────────────────────── */}
            {item.image && (
              <Image
                src={item.image}
                alt=""
                aria-hidden
                fill
                unoptimized
                className={cn(
                  "object-cover",
                  "transition-opacity duration-500",
                  // Dim by default; reveal on hover/active
                  isActive ? "opacity-70" : "opacity-25 group-hover:opacity-50",
                )}
              />
            )}

            {/* ── Gradient overlay ─────────────────────────────────────── */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />

            {/* ── Card content ─────────────────────────────────────────── */}
            <div className="relative flex h-full flex-col justify-between p-4 text-white">
              {/* Top area: count badge or icon */}
              <div className="flex justify-between items-start">
                {item.icon && (
                  <div className="opacity-80">{item.icon}</div>
                )}
                {item.count !== undefined && (
                  <span className="ml-auto rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm">
                    {item.count}
                  </span>
                )}
              </div>

              {/* Bottom area: title + optional subtitle */}
              <div className="min-w-0">
                <h3
                  className={cn(
                    "font-semibold leading-snug truncate",
                    // Slightly larger title when expanded
                    isActive ? "text-base" : "text-sm",
                    "transition-[font-size] duration-300",
                  )}
                >
                  {item.title}
                </h3>
                {item.subtitle && (
                  <p
                    className={cn(
                      "text-xs text-white/70 overflow-hidden transition-[max-height,opacity] duration-500",
                      // Reveal subtitle on hover/active
                      isActive ? "max-h-10 opacity-100" : "max-h-0 opacity-0",
                    )}
                  >
                    {item.subtitle}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Department preset ────────────────────────────────────────────────────────

/** Maps department names to Tailwind bg classes — mirrors document-card.tsx */
export const departmentCardColors: Record<string, string> = {
  HR: "bg-yellow-500",
  Finance: "bg-orange-500",
  IT: "bg-indigo-500",
  Marketing: "bg-green-500",
  Sales: "bg-blue-500",
  default: "bg-violet-500",
};

export function departmentAccent(name: string): string {
  return departmentCardColors[name] ?? departmentCardColors.default;
}
