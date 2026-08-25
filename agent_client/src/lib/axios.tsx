import {
  getAccessToken,
  getRefreshToken,
  setTokens,
  clearTokens,
  isTokenExpired,
} from "./token-store";
import { logger } from "./logger";
import { isNetworkError, isTimeoutError } from "./error-handler";
import axios, {
  AxiosError,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from "axios";

const API_BASE_URL = ""; // Uses Next.js rewrites to proxy /api/ to the backend
const API = axios.create({ 
  baseURL: API_BASE_URL,
  timeout: 300000, // 5 minutes timeout for large file uploads
});

// Refresh queue state
let isRefreshing = false;
let failedQueue: {
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}[] = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token);
  });
  failedQueue = [];
};

// Deduplicate consecutive connection alerts so the user only sees one
let lastConnectionAlertAt = 0;
const CONNECTION_ALERT_COOLDOWN_MS = 5000;

const showConnectionAlert = (message: string) => {
  const now = Date.now();
  if (now - lastConnectionAlertAt < CONNECTION_ALERT_COOLDOWN_MS) return;
  lastConnectionAlertAt = now;
  if (typeof window !== "undefined") {
    alert(message);
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
  }
};

// Interceptor
API.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  let token = getAccessToken();

  if (token && isTokenExpired()) {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearTokens();
      token = null;
    } else if (!isRefreshing) {
      isRefreshing = true;
      try {
        const refreshRes = await axios.post(`/api/refresh/`, {
          refresh_token: refreshToken,
        });

        const { access_token, refresh_token, expires } = refreshRes.data.body;

        setTokens({
          access: access_token,
          refresh: refresh_token,
          expires,
        });

        token = access_token;
        processQueue(null, access_token);
      } catch (err) {
        logger.error('api', 'Token refresh failed', err);
        processQueue(err, null);
        clearTokens();
        isRefreshing = false;
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
        return Promise.reject(err);
      }
      isRefreshing = false;
    } else {
      // Wait until refresh is done
      return new Promise((resolve, reject) => {
        failedQueue.push({
          resolve: (value?: unknown) => {
            const newToken = value as string;
            if (config.headers)
              config.headers.Authorization = `Bearer ${newToken}`;
            resolve(config);
          },
          reject,
        });
      });
    }
  }

  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }

  // For FormData, don't set Content-Type header - let axios/browser handle it
  if (config.data instanceof FormData) {
    delete (config.headers as any)['Content-Type'];
  }

  return config;
});

//  Response Interceptor
API.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    // Handle 401 errors - session expired
    if (error.response?.status === 401) {
      logger.warn('api', 'Session expired or invalid token');
      clearTokens();

      // Trigger session expired notification
      // We use dynamic import to avoid circular dependencies
      if (typeof window !== 'undefined') {
        import('@/store/sessionStore').then(({ triggerSessionExpired }) => {
          triggerSessionExpired();
        });
      }
    }

    // Handle backend connection loss: network errors (server unreachable)
    // or 502/503/504 returned by the Next.js proxy when the backend is down.
    // Show a friendly alert instead of the raw error.
    if (
      (isNetworkError(error) && !isTimeoutError(error)) ||
      (error.response && [502, 503, 504].includes(error.response.status))
    ) {
      logger.error('api', 'Backend connection lost', error, {
        status: error.response?.status,
        message: error.message,
      });
      showConnectionAlert(
        "Cannot connect to the server. The backend may be down — please try again later."
      );
    }

    return Promise.reject(error);
  }
);

export default API;
