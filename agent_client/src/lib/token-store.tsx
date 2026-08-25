const ACCESS_KEY = "access_token";
const REFRESH_KEY = "refresh_token";
const EXPIRES_KEY = "access_token_expiry";
const SESSION_COOKIE = "session_active";

export const setTokens = ({
  access,
  refresh,
  expires,
}: {
  access: string;
  refresh: string;
  expires?: string;
}) => {
  localStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
  if (expires) {
    localStorage.setItem(EXPIRES_KEY, String(new Date(expires).getTime()));
  }
  // Lightweight session marker for middleware route protection (not the JWT itself)
  document.cookie = `${SESSION_COOKIE}=1; path=/; SameSite=Lax`;
};

export const getAccessToken = (): string | null =>
  localStorage.getItem(ACCESS_KEY);

export const getRefreshToken = (): string | null =>
  localStorage.getItem(REFRESH_KEY);

export const getAccessTokenExpiry = (): number | null => {
  const exp = localStorage.getItem(EXPIRES_KEY);
  return exp ? Number(exp) : null;
};

export const isTokenExpired = (): boolean => {
  const expiry = getAccessTokenExpiry();
  const now = Date.now();
  const gracePeriod = 30 * 1000;
  return !expiry || now + gracePeriod >= expiry;
};

export const clearTokens = () => {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(EXPIRES_KEY);
  document.cookie = `${SESSION_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
};
