/**
 * useErrorHandler hook - Centralized error handling for components
 */

import { useCallback } from 'react';
import { logger } from '@/lib/logger';

export interface ErrorNotificationOptions {
  title?: string;
  duration?: number;
  action?: () => void;
}

export function useErrorHandler() {
  const handleError = useCallback(
    (error: Error | unknown, context: string, options?: ErrorNotificationOptions) => {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error(context, err.message, err);

      // Show toast/notification (integrate with your notification library)
      if (typeof window !== 'undefined') {
        const title = options?.title || 'Error';
        const message = err.message;
        // This would integrate with your toast notification system
        // e.g., showToast({ title, message, type: 'error' });
        logger.error('handler', `[${title}] ${message}`);
      }

      return err;
    },
    []
  );

  const handleAsyncError = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      context: string,
      options?: ErrorNotificationOptions
    ): Promise<T | null> => {
      try {
        return await fn();
      } catch (error) {
        handleError(error, context, options);
        return null;
      }
    },
    [handleError]
  );

  return { handleError, handleAsyncError };
}
