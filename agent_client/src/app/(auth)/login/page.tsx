"use client";
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { setTokens } from "@/lib/token-store";
import API from "@/lib/axios";
import { isTimeoutError } from "@/lib/error-handler";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";

export default function LoginPage() {
  const router = useRouter();
  const [usernameOrEmail, setUsernameOrEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await API.post(`/api/login/`, {
        username_or_email: usernameOrEmail,
        password: password,
      });

      const { access_token, refresh_token, expires } = res.data.body;
      setTokens({ access: access_token, refresh: refresh_token, expires });

      router.push("/c");
    } catch (error: unknown) {
      let errorMessage = "Your password is incorrect or this account doesn't exist. Please check and try again";
      if (isTimeoutError(error)) {
        errorMessage = "Login request timed out. Please try again.";
      } else if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as any;
        const status = axiosError.response?.status;
        if (axiosError.response?.data?.result_message) {
          errorMessage = axiosError.response.data.result_message;
        } else if (status >= 500) {
          errorMessage = "Server is currently unavailable. Please try again later.";
        }
      } else if (error instanceof Error && (error.message.includes('Network Error') || error.message.includes('Failed to fetch'))) {
        errorMessage = "Cannot connect to the server. Please check your connection and try again.";
      }
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-base-200 w-full">
      <div className="card w-full max-w-md shadow-2xl bg-base-100 p-6">
        <h2 className="text-2xl font-bold text-center mb-4">Login</h2>

        {error && (
          <div className="alert alert-error mb-4 justify-center">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="stroke-current shrink-0 h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-2">
          <InputField
            label="Username"
            type="text"
            placeholder="Enter username or email"
            value={usernameOrEmail}
            onChange={(e) => setUsernameOrEmail(e.target.value)}
            required
          />

          <InputField
            label="Password"
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <div className="form-control mt-6">
            <button
              type="submit"
              className="btn bg-primary w-full rounded-md text-white"
              disabled={loading}
            >
              {loading ? "Logging in..." : "Login"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface InputFieldProps {
  label: string;
  type: string;
  placeholder: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  required?: boolean;
}

const InputField = ({
  label,
  type,
  placeholder,
  value,
  onChange,
  required = false,
}: InputFieldProps) => (
  <div className="form-control grid grid-cols-4 items-center gap-2">
    <label className="label col-span-1">
      <span className="label-text">{label}</span>
    </label>
    <input
      type={type}
      placeholder={placeholder}
      className="input input-bordered col-span-3"
      value={value}
      onChange={onChange}
      required={required}
    />
  </div>
);
