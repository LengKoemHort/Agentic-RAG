"use client";

import { useCallback, useEffect, useRef } from "react";

interface SmoothScrollOptions {
  duration?: number;
  easing?: (t: number) => number;
  disableOnReducedMotion?: boolean;
}

// Easing functions
const easingFunctions = {
  easeOutQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  easeInOutCubic: (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  easeOutCubic: (t: number) => 1 - Math.pow(1 - t, 3),
};

export function useSmoothScroll({
  duration = 800,
  easing = easingFunctions.easeOutQuart,
  disableOnReducedMotion = true,
}: SmoothScrollOptions = {}) {
  const animationRef = useRef<number | null>(null);
  const prefersReducedMotion = useRef<boolean>(false);

  // Check for reduced motion preference
  useEffect(() => {
    if (typeof window !== "undefined") {
      const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      prefersReducedMotion.current = mediaQuery.matches;

      const handleChange = (e: MediaQueryListEvent) => {
        prefersReducedMotion.current = e.matches;
      };

      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
  }, []);

  const smoothScroll = useCallback(
    (
      element: Element | Window,
      targetPosition: { x?: number; y?: number },
      customDuration?: number,
      customEasing?: (t: number) => number,
    ) => {
      // Cancel any existing animation
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }

      // Skip animation if user prefers reduced motion
      if (disableOnReducedMotion && prefersReducedMotion.current) {
        if (element instanceof Window) {
          window.scrollTo(targetPosition.x ?? 0, targetPosition.y ?? 0);
        } else {
          element.scrollTo({
            left: targetPosition.x,
            top: targetPosition.y,
            behavior: "auto",
          });
        }
        return;
      }

      const startTime = performance.now();
      const animDuration = customDuration ?? duration;
      const easingFunc = customEasing ?? easing;

      // Get current scroll position
      let startX: number, startY: number;
      if (element instanceof Window) {
        startX = window.pageXOffset;
        startY = window.pageYOffset;
      } else {
        startX = element.scrollLeft;
        startY = element.scrollTop;
      }

      const targetX = targetPosition.x ?? startX;
      const targetY = targetPosition.y ?? startY;
      
      const deltaX = targetX - startX;
      const deltaY = targetY - startY;

      const animate = (currentTime: number) => {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / animDuration, 1);
        const easedProgress = easingFunc(progress);

        const newX = startX + deltaX * easedProgress;
        const newY = startY + deltaY * easedProgress;

        if (element instanceof Window) {
          window.scrollTo(newX, newY);
        } else {
          element.scrollTo({
            left: newX,
            top: newY,
            behavior: "auto",
          });
        }

        if (progress < 1) {
          animationRef.current = requestAnimationFrame(animate);
        } else {
          animationRef.current = null;
        }
      };

      animationRef.current = requestAnimationFrame(animate);
    },
    [duration, easing, disableOnReducedMotion],
  );

  const scrollTo = useCallback(
    (
      element: Element | Window,
      options: {
        x?: number;
        y?: number;
        duration?: number;
        easing?: (t: number) => number;
      },
    ) => {
      smoothScroll(element, { x: options.x, y: options.y }, options.duration, options.easing);
    },
    [smoothScroll],
  );

  const scrollToElement = useCallback(
    (
      container: Element | Window,
      target: Element,
      options: {
        offsetX?: number;
        offsetY?: number;
        duration?: number;
        easing?: (t: number) => number;
      } = {},
    ) => {
      const targetRect = target.getBoundingClientRect();
      let containerRect: DOMRect | { left: number; top: number };

      if (container instanceof Window) {
        containerRect = { left: 0, top: 0 };
      } else {
        containerRect = container.getBoundingClientRect();
      }

      const currentScrollX = container instanceof Window ? window.pageXOffset : container.scrollLeft;
      const currentScrollY = container instanceof Window ? window.pageYOffset : container.scrollTop;

      const targetX = currentScrollX + targetRect.left - containerRect.left + (options.offsetX ?? 0);
      const targetY = currentScrollY + targetRect.top - containerRect.top + (options.offsetY ?? 0);

      scrollTo(container, {
        x: targetX,
        y: targetY,
        duration: options.duration,
        easing: options.easing,
      });
    },
    [scrollTo],
  );

  const handleAnchorClick = useCallback(
    (
      event: MouseEvent,
      customOptions: {
        duration?: number;
        easing?: (t: number) => number;
        offsetY?: number;
      } = {},
    ) => {
      const target = event.target as HTMLElement;
      const anchor = target.closest("a[href^='#']") as HTMLAnchorElement;

      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || href === "#") return;

      const targetElement = document.querySelector(href);
      if (!targetElement) return;

      event.preventDefault();

      scrollToElement(window, targetElement, {
        offsetY: customOptions.offsetY ?? -80, // Account for fixed headers
        duration: customOptions.duration,
        easing: customOptions.easing,
      });

      // Update URL hash without scrolling
      if (history.replaceState) {
        history.replaceState(null, "", href);
      }
    },
    [scrollToElement],
  );

  const cancelAnimation = useCallback(() => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
  }, []);

  return {
    smoothScroll,
    scrollTo,
    scrollToElement,
    handleAnchorClick,
    cancelAnimation,
    prefersReducedMotion: prefersReducedMotion.current,
  };
}

// Global smooth scroll provider for document level
export function useSmoothScrollProvider(options: SmoothScrollOptions = {}) {
  const { handleAnchorClick } = useSmoothScroll(options);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      handleAnchorClick(event);
    };

    document.addEventListener("click", handleDocumentClick, { capture: true });

    return () => {
      document.removeEventListener("click", handleDocumentClick, { capture: true });
    };
  }, [handleAnchorClick]);
}