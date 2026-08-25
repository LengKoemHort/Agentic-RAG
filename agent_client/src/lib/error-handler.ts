import { AxiosError } from "axios";
import { logger } from "./logger";

/**
 * Type guard to check if error is an Axios error
 */
export function isAxiosError(error: unknown): error is AxiosError {
    return typeof error === "object" && error !== null && "isAxiosError" in error && (error as any).isAxiosError === true;
}

/**
 * Extract error message from various error types
 */
export function getErrorMessage(error: unknown): string {
    if (isAxiosError(error)) {
        if (isTimeoutError(error)) {
            return "The request took too long to complete. Please try again.";
        }
        if (isNetworkError(error)) {
            return "Unable to reach the server. Check your connection.";
        }
        const responseData = error.response?.data as { message?: string } | undefined;
        return responseData?.message || "An unexpected error occurred";
    }

    if (error instanceof Error) {
        return error.message;
    }

    if (typeof error === "string") {
        return error;
    }

    return "An unexpected error occurred";
}

/**
 * Handle errors consistently across services
 * @param error - The error to handle
 * @param context - Context for logging (e.g., "fetching chat sessions")
 * @param fallbackValue - Optional fallback value to return
 */
export function handleServiceError<T>(
    error: unknown,
    context: string,
    fallbackValue?: T
): T | never {
    const errorMessage = getErrorMessage(error);
    logger.error('handler', `Service error in ${context}`, { message: errorMessage });

    if (fallbackValue !== undefined) {
        return fallbackValue;
    }

    throw error;
}

/**
 * Check if error is a 404 Not Found error
 */
export function is404Error(error: unknown): boolean {
    return isAxiosError(error) && error.response?.status === 404;
}

/**
 * Check if error is a 401 Unauthorized error
 */
export function is401Error(error: unknown): boolean {
    return isAxiosError(error) && error.response?.status === 401;
}

/**
 * Check if error is a network error (no response from server)
 */
export function isNetworkError(error: unknown): boolean {
    return isAxiosError(error) && !error.response;
}

/**
 * Check if error is a timeout error
 */
export function isTimeoutError(error: unknown): boolean {
    return isAxiosError(error) && error.code === 'ECONNABORTED';
}

/**
 * Check if error is a connection error (server unreachable)
 */
export function isConnectionError(error: unknown): boolean {
    return isAxiosError(error) && (
        error.code === 'ENOTFOUND' || 
        error.code === 'ECONNREFUSED' || 
        error.code === 'ETIMEDOUT'
    );
}
