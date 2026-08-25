"use client";
import { useEffect } from "react";

function isAxiosErrorLike(reason: unknown): boolean {
  if (!reason || typeof reason !== "object") return false;
  const r = reason as Record<string, unknown>;
  return (
    r.isAxiosError === true ||
    (typeof (r as any)?.response?.status === "number" &&
      typeof (r as any)?.config === "object")
  );
}

export function UnhandledErrorBoundary({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const handler = (event: PromiseRejectionEvent) => {
      if (!event.reason) return;
      const msg = event.reason?.message || String(event.reason);
      if (
        msg.includes("Network Error") ||
        msg.includes("Permission denied") ||
        msg.includes("NotAllowedError") ||
        isAxiosErrorLike(event.reason)
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("unhandledrejection", handler);
    return () => window.removeEventListener("unhandledrejection", handler);
  }, []);

  return <>{children}</>;
}
