"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSmoothScroll } from "./useSmoothScroll";

interface UseChatAutoScrollOptions {
  bottomOffset?: number;
  instantBehavior?: boolean;
  isStreaming?: boolean;
  scrollDuration?: number;
}

export function useChatAutoScroll<T extends HTMLElement>({
  bottomOffset = 120,
  instantBehavior = false,
  isStreaming = false,
  scrollDuration = 800,
}: UseChatAutoScrollOptions = {}) {
  const containerRef = useRef<T | null>(null);
  const frameRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);
  const [isNearBottom, setIsNearBottom] = useState(true);

  const { scrollTo, prefersReducedMotion } = useSmoothScroll({
    duration: scrollDuration,
    disableOnReducedMotion: true,
  });

  const measureDistance = useCallback(() => {
    const element = containerRef.current;

    if (!element) {
      return true;
    }

    // Handle both regular elements and custom ScrollArea components
    const scrollElement = element.querySelector('.scroll-viewport') || element;
    
    const distanceFromBottom =
      scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
    const nextIsNearBottom = distanceFromBottom <= bottomOffset;

    stickToBottomRef.current = nextIsNearBottom;
    setIsNearBottom((previous) =>
      previous === nextIsNearBottom ? previous : nextIsNearBottom,
    );

    return nextIsNearBottom;
  }, [bottomOffset]);

  const scrollToBottom = useCallback(
    (instant: boolean = instantBehavior) => {
      const element = containerRef.current;

      if (!element) {
        return;
      }

      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }

      frameRef.current = window.requestAnimationFrame(() => {
        // Handle both regular elements and custom ScrollArea components
        const scrollElement = element.querySelector('.scroll-viewport') || element;
        
        if (instant || isStreaming || prefersReducedMotion) {
          // Instant scroll for streaming, reduced motion, or when explicitly requested
          scrollElement.scrollTo({
            top: scrollElement.scrollHeight,
            behavior: "auto",
          });
        } else {
          // Smooth JavaScript-based scroll
          scrollTo(scrollElement, {
            y: scrollElement.scrollHeight,
            duration: scrollDuration,
          });
        }
      });
    },
    [instantBehavior, isStreaming, prefersReducedMotion, scrollTo, scrollDuration],
  );

  const maybeScrollToBottom = useCallback(() => {
    if (!stickToBottomRef.current) {
      return;
    }

    scrollToBottom(isStreaming);
  }, [isStreaming, scrollToBottom]);

  useEffect(() => {
    const element = containerRef.current;

    if (!element) {
      return;
    }

    // Handle both regular elements and custom ScrollArea components
    const scrollElement = element.querySelector('.scroll-viewport') || element;

    const handleScroll = () => {
      measureDistance();
    };

    measureDistance();
    scrollElement.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      scrollElement.removeEventListener("scroll", handleScroll);

      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, [measureDistance]);

  return {
    containerRef,
    isNearBottom,
    scrollToBottom,
    maybeScrollToBottom,
  };
}
