import API from "@/lib/axios";
import { getAccessToken, getRefreshToken, setTokens, clearTokens, isTokenExpired } from "@/lib/token-store";
import { ChatSession } from "@/types/chat-session-type";
import axios, { AxiosError } from "axios";
import { logger } from "@/lib/logger";
import { validateResponse, ChatSessionSchema, ChatMessageSchema, StreamingEventSchema } from "@/lib/api-schemas";
import { withRetry } from "@/lib/retry";
import { extractSuggestions } from "@/lib/suggestion-utils";

import { is404Error, is401Error, isNetworkError, isConnectionError, isTimeoutError } from "@/lib/error-handler";

function normalizeFinalStreamingPayload(event: any): any {
  if (!event || typeof event !== "object") {
    return event;
  }

  if (!event.data || typeof event.data !== "object") {
    return event;
  }

  // Merge final event data to top level so downstream UI can read
  // answers/document_references/suggestions consistently.
  return {
    ...event,
    ...event.data,
  };
}

// Helper function to refresh access token
async function refreshAccessToken(): Promise<string | null> {
  try {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      logger.error('chat', 'No refresh token available');
      return null;
    }

    const refreshRes = await axios.post(`/api/refresh/`, {
      refresh_token: refreshToken,
    });

    const { access_token, refresh_token, expires } = refreshRes.data.body;

    setTokens({
      access: access_token,
      refresh: refresh_token,
      expires,
    });

    logger.info('chat', 'Token refreshed successfully');
    return access_token;
  } catch (error) {
    logger.error('chat', 'Token refresh failed', error);
    clearTokens();
    // Navigation to login should be handled by caller or useRouter hook
    return null;
  }
}

// Helper function to get valid access token (refreshes if needed)
async function getValidAccessToken(): Promise<string | null> {
  let token = getAccessToken();

  if (!token) {
    logger.error('chat', 'No access token available');
    return null;
  }

  // Check if token is expired and refresh if needed
  if (isTokenExpired()) {
    logger.info('chat', 'Token expired, refreshing...');
    token = await refreshAccessToken();
  }

  return token;
}

export async function createNewChatSession() {
  try {
    const res = await API.post("/api/chats/sessions/");
    const data = res.data.body;
    return validateResponse(ChatSessionSchema, data);
  } catch (error: unknown) {
    logger.error('chat', 'Error creating chat session', error);
    throw error;
  }
}

export async function getChatSessionMessages(id: string) {
  try {
    const res = await API.get(`/api/chats/sessions/${id}/`);
    return res.data;
  } catch (error: unknown) {
    // For 404 errors (session doesn't exist yet), return empty structure
    if (is404Error(error)) {
      logger.info('chat', `Session ${id} not found, returning empty structure`);
      return {
        body: {
          messages: [],
        },
      };
    }

    logger.error('chat', `Error fetching chat session ${id}`, error);
    throw error;
  }
}

export async function askBot(
  sessionId: string | null,
  message: string,
  voice_file?: FormData | null,
  documentType?: string,
  docId?: string
) {
  try {
    const url = sessionId
      ? `/api/chats/session/messages/?session_id=${sessionId}` // with session id
      : `/api/chats/session/messages/`; // no session id, creating new session before asking question

    // Increase timeout for LLM responses (especially for larger models like 27b)
    const config = {
      timeout: 300000, // 5 minutes timeout for LLM generation
    };

    return await withRetry(async () => {
      if (voice_file) {
        const res = await API.post(url, voice_file, config);
        return res.data;
      } else {
        const payload: any = {
          question: message,
          input_type: "text",
        };
        if (docId) {
          payload.doc_id = docId;
        } else if (documentType) {
          payload.file_type = documentType;
          payload.document_type = documentType;
        }
        const res = await API.post(url, payload, config);
        return res.data;
      }
    });
  } catch (error: unknown) {
    logger.error('chat', 'Error in askBot', error);
    throw error;
  }
}

export function streamBotResponse(
  sessionId: string | null,
  message: string,
  documentType?: string,
  docId?: string,
  onChunk?: (chunk: string) => void,
  onComplete?: (fullResponse: any) => void,
  onError?: (error: any) => void
) {
  let controller: AbortController | null = null;
  const fallbackToNonStreaming = async (reason: unknown): Promise<boolean> => {
    logger.warn("chat", "Streaming unavailable, falling back to askBot", reason);
    try {
      const fallbackResponse = await askBot(
        sessionId,
        message,
        null,
        documentType,
        docId
      );
      const rawPayload = fallbackResponse?.body ?? fallbackResponse;
      const completionPayload = normalizeFinalStreamingPayload(rawPayload);
      const fallbackSessionId =
        completionPayload?.session_id ??
        completionPayload?.data?.session_id ??
        (typeof completionPayload?.session === "object"
          ? completionPayload?.session?.id
          : completionPayload?.session);

      const normalizedCompletionPayload =
        completionPayload && typeof completionPayload === "object" && fallbackSessionId
          ? { ...completionPayload, session_id: fallbackSessionId }
          : completionPayload;

      const completionSuggestions = extractSuggestions(normalizedCompletionPayload);

      if (normalizedCompletionPayload && typeof normalizedCompletionPayload === "object") {
        onComplete?.(
          completionSuggestions
            ? { ...normalizedCompletionPayload, suggestions: completionSuggestions }
            : normalizedCompletionPayload
        );
      } else {
        onComplete?.(normalizedCompletionPayload);
      }
      return true;
    } catch (fallbackError) {
      logger.error("chat", "Fallback askBot failed", fallbackError);
      return false;
    }
  };

  // Async initialization to handle token refresh
  const initStream = async () => {
    try {
      // Build query parameters for the streaming endpoint
      const params = new URLSearchParams();
      params.append('question', message);
      if (sessionId) {
        params.append('session_id', sessionId);
      }
      if (docId) {
        params.append('doc_id', docId);
      } else if (documentType) {
        params.append('file_type', documentType);
      }

      // Use relative URL so the request goes through the Next.js proxy rewrites (/api/* -> backend),
      // avoiding CORS issues with direct cross-origin fetch() to the backend port.
      const buildStreamUrl = (): string => {
        const requestParams = new URLSearchParams(params.toString());
        return `/api/chats/stream/?${requestParams.toString()}`;
      };

      // Get valid token (refreshes if expired)
      const token = await getValidAccessToken();
      if (!token) {
        const error = new Error('Authentication token not available');
        onError?.(error);
        throw error;
      }

      // Create AbortController for cleanup
      controller = new AbortController();

      let fullResponse = '';
      let retryCount = 0;
      const MAX_RETRIES = 1;

      const startStreaming = async (
        authToken: string
      ): Promise<void> => {
        try {
          const url = buildStreamUrl();
          const headers: Record<string, string> = {
            Accept: "text/event-stream",
            Authorization: `Bearer ${authToken}`,
          };

          // Use fetch API instead of EventSource for better control and header support
          const response = await fetch(url, {
            method: 'GET',
            headers,
            signal: controller!.signal,
            cache: "no-store",
          });

          // Handle 401 errors by refreshing token and retrying once
          if (response.status === 401 && retryCount < MAX_RETRIES) {
            logger.warn('chat', '401 Unauthorized during streaming, refreshing token...');
            retryCount++;
            const newToken = await refreshAccessToken();
            if (newToken) {
              return startStreaming(newToken);
            } else {
              throw new Error('Failed to refresh authentication token');
            }
          }

          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }

          if (!response.body) {
            throw new Error('Response body is null');
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let completionCalled = false;

          // Read the stream
          while (true) {
            const { done, value } = await reader.read();

            if (done) {
              // Fallback: if stream ended without explicit completion and we received data, call onComplete
              if (!completionCalled && fullResponse) {
                logger.info('chat', 'Stream ended without explicit completion event, using received data');
                onComplete?.({
                  type: 'answer',
                  data: { text: fullResponse },
                  is_partial: false,
                });
                completionCalled = true;
              }
              break;
            }

            // Decode the chunk and add to buffer
            buffer += decoder.decode(value, { stream: true });

            // Process complete SSE messages
            const lines = buffer.split('\n');
            buffer = lines.pop() || ''; // Keep incomplete line in buffer

            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const dataStr = line.slice(6); // Remove 'data: ' prefix

                try {
                  const data = JSON.parse(dataStr);
                  // Validate streaming event when possible, but tolerate payload drift.
                  let event: any;
                  try {
                    event = validateResponse(StreamingEventSchema, data);
                  } catch (validationError) {
                    logger.warn('chat', 'Streaming schema validation warning, using raw event', validationError);
                    event = data;
                  }

                  logger.info('chat', `Received streaming event type: ${event.type}, is_partial: ${event.is_partial}`);

                  const normalizedSuggestions = extractSuggestions(event);
                  if (normalizedSuggestions) {
                    event = {
                      ...event,
                      suggestions: normalizedSuggestions,
                    };
                  }

                  if (event.type === 'answer' && event.data) {
                    if (event.is_partial) {
                      // Token from backend streaming
                      fullResponse += event.data.text;
                      onChunk?.(event.data.text);
                    } else {
                      // Final completion with full_answer and document_references
                      logger.info('chat', 'Processing final completion event');
                      const completionPayload = normalizeFinalStreamingPayload(event);
                      const completionSuggestions = extractSuggestions(completionPayload);
                      onComplete?.(
                        completionSuggestions
                          ? { ...completionPayload, suggestions: completionSuggestions }
                          : completionPayload
                      );
                      completionCalled = true;
                    }
                  } else if (event.type === 'status') {
                    // Status updates (could be used for progress indicators)
                    logger.info('chat', `Streaming status: ${event.message}`);
                  } else if (event.type === 'error') {
                    logger.error('chat', `Streaming error: ${event.message}`, new Error(event.message));
                    onError?.(new Error(event.message));
                    controller?.abort();
                    return;
                  } else if (event.type === 'done') {
                    logger.info('chat', 'Received done event');
                    if (!completionCalled && fullResponse) {
                        logger.warn('chat', 'Done event received but completion not called, triggering fallback');
                        onComplete?.({
                          type: 'answer',
                          data: { text: fullResponse },
                          is_partial: false,
                        });
                        completionCalled = true;
                    }
                    return;
                  }
                } catch (parseError) {
                  logger.error('chat', 'Error parsing streaming data', parseError);
                  onError?.(parseError);
                }
              }
            }
          }
        } catch (error: any) {
          if (error.name === 'AbortError') {
            logger.info('chat', 'Streaming aborted');
            return;
          }

          const fallbackSuccess = await fallbackToNonStreaming(error);
          if (fallbackSuccess) {
            logger.warn('chat', 'Streaming failed; recovered with non-streaming fallback');
            return;
          }

          logger.error('chat', 'Streaming failed and fallback also failed', error);
          onError?.(error);
        }
      };

      await startStreaming(token);
    } catch (error: unknown) {
      logger.error('chat', 'Error in streamBotResponse', error);
      onError?.(error);
    }
  };

  // Start the async initialization
  initStream();

  // Return cleanup function wrapped in an object with close method for compatibility
  return {
    close: () => {
      controller?.abort();
    },
    abort: () => {
      controller?.abort();
    }
  };
}

export async function searchChatSessions(query: string) {
  try {
    const res = await API.get("/api/chats/sessions/?archived=false");
    const allSessions = res.data.body.results || [];

    if (!query.trim()) {
      return allSessions;
    }

    // Client-side filtering by title - optimized
    const queryLower = query.toLowerCase();
    return allSessions.filter(
      (session: ChatSession) =>
        session.title?.toLowerCase().includes(queryLower)
    );
  } catch (error: unknown) {
    logger.error('chat', 'Error searching chat sessions', error);
    return [];
  }
}

interface GetChatSessionsOptions {
  title?: string;
  archived?: boolean;
}

export async function getChatSessions(options: GetChatSessionsOptions = {}): Promise<ChatSession[]> {
  try {
    const params = new URLSearchParams();
    params.append('limit', '100');
    params.append('offset', '0');
    params.append('archived', options.archived ? 'true' : 'false');
    if (options.title && options.title.trim()) {
      params.append('title', options.title.trim());
    }
    const res = await API.get(`/api/chats/sessions/?${params.toString()}`);
    return res.data?.body?.results || [];
  } catch (error: unknown) {
    logger.error('chat', 'Error fetching chat sessions', error);
    return [];
  }
}

export async function archiveChatSession(sessionId: string): Promise<ChatSession | null> {
  try {
    const res = await API.patch(`/api/chats/sessions/${sessionId}/archive/`);
    return res.data?.body ?? null;
  } catch (error: unknown) {
    logger.error('chat', `Error archiving chat session ${sessionId}`, error);
    throw error;
  }
}

export async function restoreChatSession(sessionId: string): Promise<ChatSession | null> {
  try {
    const res = await API.patch(`/api/chats/sessions/${sessionId}/restore/`);
    return res.data?.body ?? null;
  } catch (error: unknown) {
    logger.error('chat', `Error restoring chat session ${sessionId}`, error);
    throw error;
  }
}

/**
 * Search chat sessions by title only
 * Uses backend filter for efficient title search.
 */
export async function searchChatSessionsWithContent(query: string): Promise<ChatSession[]> {
  try {
    if (!query.trim()) {
      const sessions = await getChatSessions();
      return sessions.filter(s => s.message_count > 0);
    }

    // Use backend filter to search by title only
    const matchedSessions = await getChatSessions({ title: query.trim() });
    
    // Filter out empty sessions
    return matchedSessions.filter(session => session.message_count > 0);
  } catch (error: unknown) {
    logger.error('chat', 'Error searching chat sessions', error);
    return [];
  }
}

// ============================================================================
// MEMO SERVICES
// ============================================================================

export interface Memo {
  id: string;
  session: string;
  user: any;
  content: string;
  created_at: string;
  updated_at: string;
}

/**
 * Get memos for a chat session
 * @param sessionId - The chat session ID
 * @returns Array of memos or empty array on error
 */
export async function getMemos(sessionId: string): Promise<Memo[]> {
  try {
    // Validate sessionId parameter
    if (!sessionId || typeof sessionId !== 'string') {
      logger.warn('chat', `Invalid sessionId provided: ${sessionId}`);
      return [];
    }

    const res = await API.get(`/api/chats/sessions/${sessionId}/memos/`);
    return res.data.body || [];
  } catch (error: unknown) {
    // Handle network errors specifically
    if (error instanceof AxiosError) {
      // Check for network errors (no response)
      if (isNetworkError(error)) {
        logger.warn('chat', 'Network error - server may be unreachable', {
          url: error.config?.url,
          method: error.config?.method,
        });

        // Return empty array for network errors to prevent UI crashes
        return [];
      }

      // Handle connection errors (server not found, refused, etc.)
      if (isConnectionError(error)) {
        logger.error('chat', 'Connection error - server unreachable', {
          url: error.config?.url,
          method: error.config?.method,
        });

        return [];
      }

      // Handle timeout errors
      if (isTimeoutError(error)) {
        logger.warn('chat', 'Request timeout - server took too long to respond', {
          url: error.config?.url,
          method: error.config?.method,
          timeout: error.config?.timeout,
        });

        return [];
      }

      // Handle specific HTTP status codes
      if (is404Error(error)) {
        logger.info('chat', 'Session not found, returning empty memos array');
        return [];
      }

      if (is401Error(error)) {
        logger.warn('chat', 'Authentication failed when fetching memos');
        return [];
      }

      // Handle other HTTP errors
      logger.error('chat', 'HTTP error fetching memos', {
        status: error.response?.status,
        statusText: error.response?.statusText,
        url: error.config?.url,
      });

      return [];
    }

    // Handle non-Axios errors
    logger.error('chat', 'Unexpected error fetching memos', error);
    return [];
  }
}

/**
 * Create a memo for a chat session
 * @param sessionId - The chat session ID
 * @param content - The memo content
 * @returns The created memo
 */
export async function createMemo(sessionId: string, content: string): Promise<Memo> {
  try {
    const res = await API.post(`/api/chats/sessions/${sessionId}/memos/`, {
      content: content,
    });
    return res.data.body;
  } catch (error: unknown) {
    logger.error('chat', 'Error creating memo', error);
    throw error;
  }
}

/**
 * Update a memo
 * @param sessionId - The chat session ID
 * @param memoId - The memo ID
 * @param content - The updated memo content
 * @returns The updated memo
 */
export async function updateMemo(sessionId: string, memoId: string, content: string): Promise<Memo> {
  try {
    const res = await API.put(`/api/chats/sessions/${sessionId}/memos/${memoId}/`, {
      content: content,
    });
    return res.data.body;
  } catch (error: unknown) {
    logger.error('chat', 'Error updating memo', error);
    throw error;
  }
}

/**
 * Delete a memo
 * @param sessionId - The chat session ID
 * @param memoId - The memo ID
 */
export async function deleteMemo(sessionId: string, memoId: string): Promise<void> {
  try {
    await API.delete(`/api/chats/sessions/${sessionId}/memos/${memoId}/`);
  } catch (error: unknown) {
    logger.error('chat', 'Error deleting memo', error);
    throw error;
  }
}

export async function bumpChatSession(sessionId: string): Promise<void> {
  try {
    await API.post(`/api/chats/sessions/${sessionId}/bump/`);
  } catch (error: unknown) {
    logger.error('chat', 'Error bumping chat session', error);
    throw error;
  }
}
