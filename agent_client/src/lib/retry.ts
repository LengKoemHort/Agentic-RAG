/**
 * Retry utility with exponential backoff
 * Provides resilient API call handling with automatic retries
 */

import { logger } from './logger';

export interface RetryOptions {
  maxRetries?: number;
  baseDelay?: number; // ms
  maxDelay?: number; // ms
  backoffMultiplier?: number;
  retryableStatus?: number[];
}

const DEFAULT_OPTIONS: Required<RetryOptions> = {
  maxRetries: 3,
  baseDelay: 1000,
  maxDelay: 30000,
  backoffMultiplier: 2,
  retryableStatus: [408, 429, 500, 502, 503, 504],
};

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const config = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error | null = null;
  let delay = config.baseDelay;

  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Check if error is retryable
      const isRetryable = isRetryableError(error, config.retryableStatus);

      if (attempt < config.maxRetries && isRetryable) {
        logger.warn('retry', `Attempt ${attempt + 1} failed, retrying in ${delay}ms`, {
          error: lastError.message,
        });

        // Wait before retrying
        await new Promise(resolve => setTimeout(resolve, delay));

        // Calculate next delay with exponential backoff
        delay = Math.min(delay * config.backoffMultiplier, config.maxDelay);
      } else if (attempt === config.maxRetries) {
        logger.error('retry', `Max retries (${config.maxRetries}) exceeded`, lastError);
        throw lastError;
      } else {
        logger.warn('retry', 'Request not retryable, throwing immediately', {
          error: lastError.message,
        });
        throw lastError;
      }
    }
  }

  throw lastError || new Error('Unknown error in retry');
}

function isRetryableError(error: unknown, retryableStatus: number[]): boolean {
  // Check for network errors
  if (error instanceof TypeError && error.message === 'Failed to fetch') {
    return true;
  }

  // Check for axios errors with specific status codes
  if (
    error &&
    typeof error === 'object' &&
    'response' in error &&
    error.response &&
    typeof error.response === 'object' &&
    'status' in error.response
  ) {
    const status = (error.response as { status: number }).status;
    return retryableStatus.includes(status);
  }

  return false;
}
