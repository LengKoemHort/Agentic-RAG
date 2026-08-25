import { useRef, useCallback, useEffect, useMemo } from 'react';

interface StreamingConfig {
  throttleMs?: number;       // Minimum ms between UI updates (0 = no throttle)
}

interface StreamingState {
  buffer: string;
  isStreaming: boolean;
}

export function useOptimizedStreaming(config: StreamingConfig = {}) {
  const {
    throttleMs = 0,  // No throttling by default - immediate updates
  } = config;

  const stateRef = useRef<StreamingState>({
    buffer: '',
    isStreaming: false,
  });

  const lastUpdateRef = useRef<number>(0);
  const animationFrameRef = useRef<number | null>(null);
  const onUpdateRef = useRef<((content: string) => void) | null>(null);
  const onCompleteRef = useRef<((response: any) => void) | null>(null);
  const onErrorRef = useRef<((error: any) => void) | null>(null);

  const flushUpdate = useCallback(() => {
    const content = stateRef.current.buffer;
    if (onUpdateRef.current && content) {
      onUpdateRef.current(content);
    }
    lastUpdateRef.current = performance.now();
  }, []);

  const startStreaming = useCallback(() => {
    stateRef.current.isStreaming = true;
    stateRef.current.buffer = '';
    lastUpdateRef.current = 0;
  }, []);

  const addChunk = useCallback((chunk: string) => {
    stateRef.current.buffer += chunk;

    if (throttleMs > 0) {
      const now = performance.now();
      if (now - lastUpdateRef.current >= throttleMs) {
        flushUpdate();
      } else {
        // Schedule update via requestAnimationFrame for smooth rendering
        if (!animationFrameRef.current) {
          animationFrameRef.current = requestAnimationFrame(() => {
            animationFrameRef.current = null;
            flushUpdate();
          });
        }
      }
    } else {
      // No throttling - immediate update
      flushUpdate();
    }
  }, [throttleMs, flushUpdate]);

  const completeStreaming = useCallback((response: any) => {
    stateRef.current.isStreaming = false;

    // Cancel any pending animation frame
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    // Call completion callback
    if (onCompleteRef.current) {
      onCompleteRef.current(response);
    }

    stateRef.current.buffer = '';
  }, []);

  const errorStreaming = useCallback((error: any) => {
    stateRef.current.isStreaming = false;

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (onErrorRef.current) {
      onErrorRef.current(error);
    }

    stateRef.current.buffer = '';
  }, []);

  const stopStreaming = useCallback(() => {
    stateRef.current.isStreaming = false;
    
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  const onUpdateCb = useCallback((callback: (content: string) => void) => {
    onUpdateRef.current = callback;
  }, []);
  const onCompleteCb = useCallback((callback: (response: any) => void) => {
    onCompleteRef.current = callback;
  }, []);
  const onErrorCb = useCallback((callback: (error: any) => void) => {
    onErrorRef.current = callback;
  }, []);
  const getBuffer = useCallback(() => stateRef.current.buffer, []);
  const isStreamingCb = useCallback(() => stateRef.current.isStreaming, []);

  // Stable object — identity only changes if a callback changes (they're all useCallback with [])
  return useMemo(() => ({
    startStreaming,
    addChunk,
    completeStreaming,
    errorStreaming,
    stopStreaming,
    onUpdate: onUpdateCb,
    onComplete: onCompleteCb,
    onError: onErrorCb,
    getBuffer,
    isStreaming: isStreamingCb,
  }), [startStreaming, addChunk, completeStreaming, errorStreaming, stopStreaming,
       onUpdateCb, onCompleteCb, onErrorCb, getBuffer, isStreamingCb]);
}
