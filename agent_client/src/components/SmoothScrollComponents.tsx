"use client";

import React, { useRef } from "react";
import { useSmoothScroll } from "@/hooks/useSmoothScroll";
import { logger } from "@/lib/logger";

interface SmoothScrollButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  target?: Element | Window | string; // Element, Window, or selector string
  scrollTo?: { x?: number; y?: number };
  duration?: number;
  offset?: { x?: number; y?: number };
  children: React.ReactNode;
}

export function SmoothScrollButton({
  target,
  scrollTo,
  duration = 800,
  offset = { x: 0, y: -80 },
  children,
  onClick,
  ...props
}: SmoothScrollButtonProps) {
  const { scrollTo: smoothScrollTo, scrollToElement } = useSmoothScroll({
    duration,
    disableOnReducedMotion: true,
  });

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (onClick) {
      onClick(event);
    }

    if (!target) return;

    let targetElement: Element | Window;

    if (typeof target === "string") {
      const element = document.querySelector(target);
      if (!element) {
        logger.warn('scroll', `SmoothScrollButton: Target element "${target}" not found`);
        return;
      }
      targetElement = element;
    } else {
      targetElement = target;
    }

    if (scrollTo) {
      // Direct scroll to coordinates
      smoothScrollTo(targetElement, {
        x: scrollTo.x,
        y: scrollTo.y,
        duration,
      });
    } else if (targetElement instanceof Element) {
      // Scroll to element
      const container = window; // Default to window
      scrollToElement(container, targetElement, {
        offsetX: offset.x,
        offsetY: offset.y,
        duration,
      });
    }
  };

  return (
    <button {...props} onClick={handleClick}>
      {children}
    </button>
  );
}

interface SmoothScrollToTopProps {
  className?: string;
  children?: React.ReactNode;
  duration?: number;
  showAt?: number; // Show button when scrolled down this many pixels
}

export function SmoothScrollToTop({
  className = "",
  children,
  duration = 600,
  showAt = 400,
}: SmoothScrollToTopProps) {
  const [isVisible, setIsVisible] = React.useState(false);
  const { scrollTo } = useSmoothScroll({ duration, disableOnReducedMotion: true });

  React.useEffect(() => {
    const toggleVisibility = () => {
      setIsVisible(window.pageYOffset > showAt);
    };

    window.addEventListener("scroll", toggleVisibility, { passive: true });
    toggleVisibility(); // Check initial state

    return () => window.removeEventListener("scroll", toggleVisibility);
  }, [showAt]);

  const scrollToTop = () => {
    scrollTo(window, { x: 0, y: 0, duration });
  };

  if (!isVisible) {
    return null;
  }

  return (
    <button
      onClick={scrollToTop}
      className={`fixed bottom-4 right-4 z-50 ${className}`}
      aria-label="Scroll to top"
    >
      {children || "↑"}
    </button>
  );
}

interface SmoothAnchorLinkProps
  extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  duration?: number;
  offset?: number;
  children: React.ReactNode;
}

export function SmoothAnchorLink({
  href,
  duration = 800,
  offset = -80,
  children,
  onClick,
  ...props
}: SmoothAnchorLinkProps) {
  const { scrollToElement } = useSmoothScroll({
    duration,
    disableOnReducedMotion: true,
  });

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (onClick) {
      onClick(event);
    }

    if (!href.startsWith("#")) {
      return; // Let normal navigation happen
    }

    event.preventDefault();

    const targetElement = document.querySelector(href);
    if (!targetElement) {
      logger.warn('scroll', `SmoothAnchorLink: Target element "${href}" not found`);
      return;
    }

    scrollToElement(window, targetElement, {
      offsetY: offset,
      duration,
    });

    // Update URL without scrolling
    if (history.replaceState) {
      history.replaceState(null, "", href);
    }
  };

  return (
    <a {...props} href={href} onClick={handleClick}>
      {children}
    </a>
  );
}