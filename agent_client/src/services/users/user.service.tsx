import API from "@/lib/axios";
import { setTokens } from "@/lib/token-store";
import { User } from "@/types/user-type";
import axios, { AxiosError } from "axios";
import { logger } from "@/lib/logger";
import { validateResponse, UserSchema, LoginResponseSchema } from "@/lib/api-schemas";
import { withRetry } from "@/lib/retry";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";

/**
 * Get current authenticated user
 * @returns User object or fallback user if request fails
 */
export const getUser = async (): Promise<User> => {
  try {
    const res = await API.get("/api/whoami/");
    return validateResponse(UserSchema, res.data.body);
  } catch (error) {
    logger.warn('user', 'Failed to fetch user, using fallback data', error);

    // Fallback user data when backend is not available
    // IMPORTANT: Use minimal permissions by default (do NOT use Admin group)
    const fallbackUser: User = {
      id: "1",
      username: "guest",
      email: "guest@example.com",
      first_name: "Guest",
      last_name: "User",
      is_active: true,
      groups: [], // No groups = no special permissions
    };

    return fallbackUser;
  }
};

/**
 * Get user profile
 */
export const getProfile = async (): Promise<User> => {
  const res = await API.get("/api/profile/");
  return res.data.body;
};

/**
 * Update user profile
 */
export const updateProfile = async (data: Partial<User>): Promise<User> => {
  const res = await API.patch("/api/profile/", data);
  return res.data.body;
};

/**
 * Update user avatar
 */
export const updateAvatar = async (file: File): Promise<User> => {
  const formData = new FormData();
  formData.append('avatar', file);
  const res = await API.post("/api/profile/avatar/", formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return res.data.body;
};

/**
 * Login with username or email and password
 * @param usernameOrEmail - Username or email address
 * @param password - User password
 * @returns User object after successful login
 */
export const login = async (usernameOrEmail: string, password: string): Promise<User> => {
  try {
    const res = await withRetry(
      () =>
        axios.post(`${API_BASE_URL}/api/login/`, {
          username_or_email: usernameOrEmail,
          password: password,
        }),
      {
        maxRetries: 2,
        retryableStatus: [408, 429, 500, 502, 503, 504],
      }
    );

    const loginResponse = validateResponse(LoginResponseSchema, res.data);
    const body = loginResponse.body;

    setTokens({
      access: body.access_token,
      refresh: body.refresh_token,
      expires: body.expires,
    });

    logger.info('user', 'Login successful');

    // Fetch user details after login
    return await getUser();
  } catch (error: unknown) {
    const errorMessage =
      error instanceof AxiosError
        ? error.response?.data?.result_message || 'Login failed'
        : error instanceof Error
        ? error.message
        : 'Login failed';

    logger.error('user', 'Login failed', error);
    throw new Error(errorMessage);
  }
};
