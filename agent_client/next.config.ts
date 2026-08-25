import { createRequire } from "node:module";
import type { NextConfig } from "next";

const require = createRequire(import.meta.url);
const sharedCacheEnabled = Boolean(process.env.REDIS_URL?.trim());
const deploymentId = process.env.NEXT_DEPLOYMENT_ID?.trim() || undefined;
const buildId = process.env.NEXT_BUILD_ID?.trim() || deploymentId;
const backendProxyBaseUrl = process.env.BACKEND_PROXY_BASE_URL?.trim().replace(/\/+$/, "") || "";

const parseOriginHost = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return "";

  if (trimmed.includes("://")) {
    try {
      return new URL(trimmed).hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  const withoutPath = trimmed.split("/")[0];
  return withoutPath.split(":")[0].toLowerCase();
};

const configuredAllowedOrigins = (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "localhost,127.0.0.1")
  .split(",")
  .map(parseOriginHost)
  .filter(Boolean);

const allowedDevOrigins = Array.from(
  new Set([
    ...configuredAllowedOrigins,
    parseOriginHost(process.env.HOST_IP ?? ""),
    parseOriginHost(process.env.LOCAL_HOSTNAME ?? ""),
    "0.0.0.0",
  ]),
);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https://192.168.161.72:3001 https://docbot-uat.amkcambodia.com http://192.168.161.72:8001 https://media.istockphoto.com https://amkcambodia.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://192.168.161.72:3001 https://docbot-uat.amkcambodia.com http://192.168.161.72:8001",
      "media-src 'self' blob:",
      "worker-src blob:",
      "frame-src 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "media.istockphoto.com",
      },
    ],
    ...(sharedCacheEnabled ? { customCacheHandler: true } : {}),
  },
  allowedDevOrigins,
  serverExternalPackages: ["@react-pdf/renderer", "redis"],
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
  env: {
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  async rewrites() {
    if (!backendProxyBaseUrl) {
      return [];
    }

    return [
      {
        source: "/api/:path*",
        destination: `${backendProxyBaseUrl}/api/:path*`,
      },
      {
        source: "/media/:path*",
        destination: `${backendProxyBaseUrl}/media/:path*`,
      },
      {
        source: "/docx_extracted_images/:path*",
        destination: `${backendProxyBaseUrl}/docx_extracted_images/:path*`,
      },
      {
        source: "/download/:path*",
        destination: `${backendProxyBaseUrl}/download/:path*`,
      },
      {
        source: "/health/:path*",
        destination: `${backendProxyBaseUrl}/health/:path*`,
      },
      {
        source: "/admin/:path*",
        destination: `${backendProxyBaseUrl}/admin/:path*`,
      },
      {
        source: "/whoami/",
        destination: `${backendProxyBaseUrl}/whoami/`,
      },
    ];
  },
  turbopack: {
    root: __dirname,
  },
  ...(deploymentId ? { deploymentId } : {}),
  ...(buildId
    ? {
        generateBuildId: async () => buildId,
      }
    : {}),
  ...(sharedCacheEnabled
    ? {
        cacheHandler: require.resolve("./cache-handler.cjs"),
        cacheMaxMemorySize: 0,
      }
    : {}),
};

export default nextConfig;
