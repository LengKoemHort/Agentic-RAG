"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface UseChatAutoScrollOptions {
  bottomOffset?: number;
  instantBehavior?: ScrollBehavior;
  smoothBehavior?: ScrollBehavior;
  isStreaming?: boolean;
}

export function useChatAutoScroll<T extends HTMLElement>({
  bottomOffset = 120,
  instantBehavior = "auto",
  smoothBehavior = "smooth",
  isStreaming = false,
}: UseChatAutoScrollOptions = {}) {
  const containerRef = useRef<T | null>(null);
  const frameRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);
  const [isNearBottom, setIsNearBottom] = useState(true);

  const measureDistance = useCallback(() => {
    const element = containerRef.current;

    if (!element) {
      return true;
    }

    const distanceFromBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    const nextIsNearBottom = distanceFromBottom <= bottomOffset;

    stickToBottomRef.current = nextIsNearBottom;
    setIsNearBottom((previous) =>
      previous === nextIsNearBottom ? previous : nextIsNearBottom,
    );

    return nextIsNearBottom;
  }, [bottomOffset]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = smoothBehavior) => {
      const element = containerRef.current;

      if (!element) {
        return;
      }

      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }

      frameRef.current = window.requestAnimationFrame(() => {
        element.scrollTo({
          top: element.scrollHeight,
          behavior,
        });
      });
    },
    [smoothBehavior],
  );

  const maybeScrollToBottom = useCallback(() => {
    if (!stickToBottomRef.current) {
      return;
    }

    scrollToBottom(isStreaming ? instantBehavior : smoothBehavior);
  }, [instantBehavior, isStreaming, scrollToBottom, smoothBehavior]);

  useEffect(() => {
    const element = containerRef.current;

    if (!element) {
      return;
    }

    const handleScroll = () => {
      measureDistance();
    };

    measureDistance();
    element.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      element.removeEventListener("scroll", handleScroll);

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
