"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

type ScrollDirection = "vertical" | "horizontal" | "both";
type ScrollSnap = "none" | "x" | "y" | "both";

const directionClasses: Record<ScrollDirection, string> = {
  vertical: "overflow-y-auto overflow-x-hidden",
  horizontal: "overflow-x-auto overflow-y-hidden",
  both: "overflow-auto",
};

const snapClasses: Record<ScrollSnap, string> = {
  none: "",
  x: "scroll-snap-inline scroll-snap-start",
  y: "scroll-snap-block scroll-snap-start",
  both: "scroll-snap-both scroll-snap-start",
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const isLikelyTouchpad = (event: WheelEvent) => {
  const hasFractionalDelta =
    !Number.isInteger(event.deltaX) || !Number.isInteger(event.deltaY);

  return (
    event.deltaMode === 0 &&
    (hasFractionalDelta ||
      (Math.abs(event.deltaX) < 48 && Math.abs(event.deltaY) < 48))
  );
};

const normalizeWheelDelta = (
  delta: number,
  deltaMode: number,
  viewportSize: number,
) => {
  if (deltaMode === 1) {
    return delta * 18;
  }

  if (deltaMode === 2) {
    return delta * viewportSize * 0.85;
  }

  return delta;
};

export interface ScrollAreaProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "className"> {
  className?: string;
  containerClassName?: string;
  direction?: ScrollDirection;
  snap?: ScrollSnap;
  hideScrollbar?: boolean;
  smooth?: boolean;
  smoothWheel?: boolean;
  minThumbSize?: number;
}

const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  (
    {
      children,
      className,
      containerClassName,
      direction = "vertical",
      snap = "none",
      hideScrollbar = true,
      smooth = true,
      smoothWheel = true,
      minThumbSize = 36,
      ...props
    },
    forwardedRef,
  ) => {
    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const viewportRef = React.useRef<HTMLDivElement | null>(null);
    const verticalTrackRef = React.useRef<HTMLDivElement | null>(null);
    const verticalThumbRef = React.useRef<HTMLDivElement | null>(null);
    const horizontalTrackRef = React.useRef<HTMLDivElement | null>(null);
    const horizontalThumbRef = React.useRef<HTMLDivElement | null>(null);
    const syncFrameRef = React.useRef<number | null>(null);
    const animationFrameRef = React.useRef<number | null>(null);
    const revealTimeoutRef = React.useRef<number | null>(null);
    const scrollStateRef = React.useRef({
      currentX: 0,
      currentY: 0,
      targetX: 0,
      targetY: 0,
    });

    React.useImperativeHandle(
      forwardedRef,
      () => viewportRef.current as HTMLDivElement,
    );

    const revealChrome = React.useCallback(() => {
      const root = rootRef.current;

      if (!root) {
        return;
      }

      root.dataset.scrolling = "true";

      if (revealTimeoutRef.current !== null) {
        window.clearTimeout(revealTimeoutRef.current);
      }

      revealTimeoutRef.current = window.setTimeout(() => {
        if (rootRef.current) {
          delete rootRef.current.dataset.scrolling;
        }
      }, 480);
    }, []);

    const syncScrollbarChrome = React.useCallback(() => {
      const viewport = viewportRef.current;
      const verticalTrack = verticalTrackRef.current;
      const verticalThumb = verticalThumbRef.current;
      const horizontalTrack = horizontalTrackRef.current;
      const horizontalThumb = horizontalThumbRef.current;

      if (!viewport) {
        return;
      }

      const canScrollVertically =
        direction !== "horizontal" &&
        viewport.scrollHeight > viewport.clientHeight + 1;
      const canScrollHorizontally =
        direction !== "vertical" &&
        viewport.scrollWidth > viewport.clientWidth + 1;

      if (verticalTrack && verticalThumb) {
        verticalTrack.dataset.visible = canScrollVertically ? "true" : "false";

        if (canScrollVertically) {
          const trackSize = verticalTrack.clientHeight;
          const thumbSize = Math.max(
            minThumbSize,
            (viewport.clientHeight / viewport.scrollHeight) * trackSize,
          );
          const thumbTravel = trackSize - thumbSize;
          const scrollRange = viewport.scrollHeight - viewport.clientHeight;
          const thumbOffset =
            scrollRange > 0 ? (viewport.scrollTop / scrollRange) * thumbTravel : 0;

          verticalThumb.style.height = `${thumbSize}px`;
          verticalThumb.style.transform = `translate3d(0, ${thumbOffset}px, 0)`;
        }
      }

      if (horizontalTrack && horizontalThumb) {
        horizontalTrack.dataset.visible = canScrollHorizontally
          ? "true"
          : "false";

        if (canScrollHorizontally) {
          const trackSize = horizontalTrack.clientWidth;
          const thumbSize = Math.max(
            minThumbSize,
            (viewport.clientWidth / viewport.scrollWidth) * trackSize,
          );
          const thumbTravel = trackSize - thumbSize;
          const scrollRange = viewport.scrollWidth - viewport.clientWidth;
          const thumbOffset =
            scrollRange > 0 ? (viewport.scrollLeft / scrollRange) * thumbTravel : 0;

          horizontalThumb.style.width = `${thumbSize}px`;
          horizontalThumb.style.transform = `translate3d(${thumbOffset}px, 0, 0)`;
        }
      }
    }, [direction, minThumbSize]);

    const scheduleChromeSync = React.useCallback(() => {
      if (syncFrameRef.current !== null) {
        window.cancelAnimationFrame(syncFrameRef.current);
      }

      syncFrameRef.current = window.requestAnimationFrame(() => {
        syncScrollbarChrome();
      });
    }, [syncScrollbarChrome]);

    React.useEffect(() => {
      scheduleChromeSync();
    });

    React.useEffect(() => {
      const viewport = viewportRef.current;

      if (!viewport) {
        return;
      }

      const resizeObserver = new ResizeObserver(() => {
        scheduleChromeSync();
      });

      resizeObserver.observe(viewport);

      Array.from(viewport.children).forEach((child) => {
        resizeObserver.observe(child);
      });

      return () => {
        resizeObserver.disconnect();
      };
    }, [children, scheduleChromeSync]);

    React.useEffect(() => {
      const viewport = viewportRef.current;

      if (!viewport) {
        return;
      }

      const handleScroll = () => {
        scrollStateRef.current.currentX = viewport.scrollLeft;
        scrollStateRef.current.currentY = viewport.scrollTop;
        scrollStateRef.current.targetX = viewport.scrollLeft;
        scrollStateRef.current.targetY = viewport.scrollTop;
        scheduleChromeSync();
        revealChrome();
      };

      handleScroll();
      viewport.addEventListener("scroll", handleScroll, { passive: true });

      return () => {
        viewport.removeEventListener("scroll", handleScroll);
      };
    }, [revealChrome, scheduleChromeSync]);

    const isDraggingRef = React.useRef(false);
    const dragStartRef = React.useRef({ x: 0, y: 0, scrollTop: 0, scrollLeft: 0 });

    React.useEffect(() => {
      const viewport = viewportRef.current;
      const verticalTrack = verticalTrackRef.current;
      const verticalThumb = verticalThumbRef.current;
      const horizontalTrack = horizontalTrackRef.current;
      const horizontalThumb = horizontalThumbRef.current;

      if (!viewport) return;

      const handleThumbMouseDown = (e: MouseEvent, isVertical: boolean) => {
        e.preventDefault();
        e.stopPropagation();
        isDraggingRef.current = true;
        dragStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          scrollTop: viewport.scrollTop,
          scrollLeft: viewport.scrollLeft,
        };
        document.body.style.cursor = isVertical ? 'grabbing' : 'grabbing';
        document.body.style.userSelect = 'none';
      };

      const handleTrackMouseDown = (e: MouseEvent, isVertical: boolean) => {
        e.preventDefault();
        e.stopPropagation();
        
        const rect = viewport.getBoundingClientRect();
        const verticalThumbRect = verticalThumb?.getBoundingClientRect();
        const horizontalThumbRect = horizontalThumb?.getBoundingClientRect();
        const isOnThumb = isVertical
          ? Boolean(
              verticalThumbRect &&
                e.clientY >= verticalThumbRect.top &&
                e.clientY <= verticalThumbRect.bottom,
            )
          : Boolean(
              horizontalThumbRect &&
                e.clientX >= horizontalThumbRect.left &&
                e.clientX <= horizontalThumbRect.right,
            );
        
        if (isOnThumb) return;

        const maxScroll = isVertical 
          ? viewport.scrollHeight - viewport.clientHeight 
          : viewport.scrollWidth - viewport.clientWidth;
        
        if (maxScroll <= 0) return;

        const trackPos = isVertical 
          ? (e.clientY - rect.top) / rect.height 
          : (e.clientX - rect.left) / rect.width;
        
        const targetScroll = trackPos * maxScroll;
        
        if (isVertical) {
          viewport.scrollTo({ top: targetScroll, behavior: 'auto' });
        } else {
          viewport.scrollTo({ left: targetScroll, behavior: 'auto' });
        }
      };

      const handleMouseMove = (e: MouseEvent) => {
        if (!isDraggingRef.current) return;
        
        const deltaX = e.clientX - dragStartRef.current.x;
        const deltaY = e.clientY - dragStartRef.current.y;
        
        const verticalThumbSize = verticalThumbRef.current?.clientHeight || 0;
        const verticalTrackSize = verticalTrackRef.current?.clientHeight || 1;
        const verticalScrollRange = viewport.scrollHeight - viewport.clientHeight;
        const verticalRatio = verticalScrollRange / (verticalTrackSize - verticalThumbSize);
        
        const horizontalThumbSize = horizontalThumbRef.current?.clientWidth || 0;
        const horizontalTrackSize = horizontalTrackRef.current?.clientWidth || 1;
        const horizontalScrollRange = viewport.scrollWidth - viewport.clientWidth;
        const horizontalRatio = horizontalScrollRange / (horizontalTrackSize - horizontalThumbSize);

        if (direction === 'vertical' || direction === 'both') {
          viewport.scrollTop = dragStartRef.current.scrollTop + deltaY * verticalRatio;
        }
        if (direction === 'horizontal' || direction === 'both') {
          viewport.scrollLeft = dragStartRef.current.scrollLeft + deltaX * horizontalRatio;
        }
      };

      const handleMouseUp = () => {
        isDraggingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      if (verticalThumb) {
        verticalThumb.addEventListener('mousedown', (e) => handleThumbMouseDown(e, true));
      }
      if (horizontalThumb) {
        horizontalThumb.addEventListener('mousedown', (e) => handleThumbMouseDown(e, false));
      }
      if (verticalTrack) {
        verticalTrack.addEventListener('mousedown', (e) => handleTrackMouseDown(e, true));
      }
      if (horizontalTrack) {
        horizontalTrack.addEventListener('mousedown', (e) => handleTrackMouseDown(e, false));
      }

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);

      return () => {
        if (verticalThumb) {
          verticalThumb.removeEventListener('mousedown', (e) => handleThumbMouseDown(e, true));
        }
        if (horizontalThumb) {
          horizontalThumb.removeEventListener('mousedown', (e) => handleThumbMouseDown(e, false));
        }
        if (verticalTrack) {
          verticalTrack.removeEventListener('mousedown', (e) => handleTrackMouseDown(e, true));
        }
        if (horizontalTrack) {
          horizontalTrack.removeEventListener('mousedown', (e) => handleTrackMouseDown(e, false));
        }
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }, [direction]);

    React.useEffect(() => {
      const viewport = viewportRef.current;
      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      if (!viewport || !smoothWheel || prefersReducedMotion) {
        return;
      }

      const animate = () => {
        const viewportNode = viewportRef.current;

        if (!viewportNode) {
          animationFrameRef.current = null;
          return;
        }

        const state = scrollStateRef.current;
        const nextX = state.currentX + (state.targetX - state.currentX) * 0.18;
        const nextY = state.currentY + (state.targetY - state.currentY) * 0.18;

        if (Math.abs(state.targetX - nextX) < 0.6) {
          state.currentX = state.targetX;
        } else {
          state.currentX = nextX;
        }

        if (Math.abs(state.targetY - nextY) < 0.6) {
          state.currentY = state.targetY;
        } else {
          state.currentY = nextY;
        }

        viewportNode.scrollTo({
          left: state.currentX,
          top: state.currentY,
          behavior: "auto",
        });

        if (
          state.currentX !== state.targetX ||
          state.currentY !== state.targetY
        ) {
          animationFrameRef.current = window.requestAnimationFrame(animate);
        } else {
          animationFrameRef.current = null;
        }
      };

      const handleWheel = (event: WheelEvent) => {
        if (event.ctrlKey || event.metaKey || isLikelyTouchpad(event)) {
          return;
        }

        const useHorizontal =
          direction === "horizontal" ||
          (direction === "both" &&
            (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)));

        if (useHorizontal) {
          const maxScroll = viewport.scrollWidth - viewport.clientWidth;

          if (maxScroll <= 0) {
            return;
          }

          const delta = normalizeWheelDelta(
            event.deltaX || event.deltaY,
            event.deltaMode,
            viewport.clientWidth,
          );
          const currentTarget = scrollStateRef.current.targetX || viewport.scrollLeft;
          const nextTarget = clamp(currentTarget + delta, 0, maxScroll);

          if (nextTarget === currentTarget) {
            return;
          }

          event.preventDefault();
          scrollStateRef.current.targetX = nextTarget;
          scrollStateRef.current.currentX = viewport.scrollLeft;
        } else {
          const maxScroll = viewport.scrollHeight - viewport.clientHeight;

          if (maxScroll <= 0) {
            return;
          }

          const delta = normalizeWheelDelta(
            event.deltaY,
            event.deltaMode,
            viewport.clientHeight,
          );
          const currentTarget = scrollStateRef.current.targetY || viewport.scrollTop;
          const nextTarget = clamp(currentTarget + delta, 0, maxScroll);

          if (nextTarget === currentTarget) {
            return;
          }

          event.preventDefault();
          scrollStateRef.current.targetY = nextTarget;
          scrollStateRef.current.currentY = viewport.scrollTop;
        }

        revealChrome();

        if (animationFrameRef.current === null) {
          animationFrameRef.current = window.requestAnimationFrame(animate);
        }
      };

      viewport.addEventListener("wheel", handleWheel, { passive: false });

      return () => {
        viewport.removeEventListener("wheel", handleWheel);

        if (animationFrameRef.current !== null) {
          window.cancelAnimationFrame(animationFrameRef.current);
          animationFrameRef.current = null;
        }
      };
    }, [direction, revealChrome, smoothWheel]);

    React.useEffect(() => {
      return () => {
        if (syncFrameRef.current !== null) {
          window.cancelAnimationFrame(syncFrameRef.current);
        }

        if (animationFrameRef.current !== null) {
          window.cancelAnimationFrame(animationFrameRef.current);
        }

        if (revealTimeoutRef.current !== null) {
          window.clearTimeout(revealTimeoutRef.current);
        }
      };
    }, []);

    return (
      <div
        ref={rootRef}
        className={cn("scroll-area-root min-h-0 min-w-0", containerClassName)}
      >
        <div
          ref={viewportRef}
          className={cn(
            "scroll-shell scroll-viewport h-full w-full rounded-[inherit]",
            directionClasses[direction],
            snapClasses[snap],
            hideScrollbar ? "scrollbar-hidden" : "scrollbar-minimal",
            className,
          )}
          {...props}
        >
          {children}
        </div>

        <div
          ref={verticalTrackRef}
          aria-hidden="true"
          data-visible="false"
          className="scrollbar-track scrollbar-track-y"
        >
          <div ref={verticalThumbRef} className="scrollbar-thumb scrollbar-thumb-y" />
        </div>

        <div
          ref={horizontalTrackRef}
          aria-hidden="true"
          data-visible="false"
          className="scrollbar-track scrollbar-track-x"
        >
          <div
            ref={horizontalThumbRef}
            className="scrollbar-thumb scrollbar-thumb-x"
          />
        </div>
      </div>
    );
  },
);

ScrollArea.displayName = "ScrollArea";

export default ScrollArea;
