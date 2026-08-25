const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const dotenv = require("dotenv");
const next = require("next");

dotenv.config({ path: path.join(__dirname, ".env") });

const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const HOST = process.env.HOST || "0.0.0.0";
const PORT = process.env.PORT || 3001;
const LOCAL_HOSTNAME = process.env.LOCAL_HOSTNAME || "192.168.161.72";
const HTTPS_KEY_PATH =
  process.env.HTTPS_KEY_PATH ||
  path.join(__dirname, "certs", "internal_AMK.key");
const HTTPS_CERT_PATH =
  process.env.HTTPS_CERT_PATH ||
  path.join(__dirname, "certs", "server.crt");
const backendProxyUrl = process.env.BACKEND_PROXY_BASE_URL
  ? new URL(process.env.BACKEND_PROXY_BASE_URL)
  : null;
const backendProxyTransport = backendProxyUrl?.protocol === "https:" ? https : http;
const BACKEND_PROXY_PREFIXES = [
  "/api",
  "/media",
  "/docx_extracted_images",
  "/download",
  "/health",
  "/admin",
  "/whoami",
];
function parseTimeoutMs(rawValue, fallbackMs) {
  const parsed = Number.parseInt(String(rawValue ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallbackMs;
  }
  return parsed;
}

const BACKEND_PROXY_TIMEOUT_MS = parseTimeoutMs(process.env.BACKEND_PROXY_TIMEOUT_MS, 300000);
const BACKEND_PROXY_STREAM_TIMEOUT_MS = parseTimeoutMs(
  process.env.BACKEND_PROXY_STREAM_TIMEOUT_MS,
  0,
);
const BACKEND_PROXY_RETRY_COUNT = parseTimeoutMs(
  process.env.BACKEND_PROXY_RETRY_COUNT,
  1,
);
const BACKEND_PROXY_RETRY_DELAY_MS = parseTimeoutMs(
  process.env.BACKEND_PROXY_RETRY_DELAY_MS,
  150,
);
const BACKEND_PROXY_REJECT_UNAUTHORIZED =
  process.env.BACKEND_PROXY_REJECT_UNAUTHORIZED !== "false";
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "http2-settings",
]);

function sanitizeProxyHeaders(inputHeaders = {}) {
  const outputHeaders = {};
  for (const [key, value] of Object.entries(inputHeaders)) {
    if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      continue;
    }
    outputHeaders[key] = value;
  }
  return outputHeaders;
}

function methodHasRequestBody(method = "") {
  const normalized = method.toUpperCase();
  return normalized !== "GET" && normalized !== "HEAD";
}

function readPemFile(filePath, label, blockTypePattern) {
  const raw = fs.readFileSync(filePath, "utf8");
  const blockMatcher = new RegExp(
    String.raw`-----BEGIN (${blockTypePattern})-----[\s\S]+?-----END \1-----`,
    "g",
  );
  const blocks = raw.match(blockMatcher);

  if (!blocks || blocks.length === 0) {
    throw new Error(`No valid ${label} PEM block found in ${filePath}`);
  }

  return `${blocks.join("\n")}\n`;
}

const httpsOptions = {
  key: readPemFile(
    HTTPS_KEY_PATH,
    "private key",
    "(?:RSA |EC |ENCRYPTED )?PRIVATE KEY",
  ),
  cert: readPemFile(HTTPS_CERT_PATH, "certificate", "CERTIFICATE"),
};

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (
        net.family === "IPv4" &&
        !net.internal &&
        net.address.startsWith("192.168.")
      ) {
        results.push(net.address);
      }
    }
  }

  return results;
}

function shouldProxyRequest(rawUrl = "") {
  if (!backendProxyUrl) {
    return false;
  }

  const pathname = rawUrl.split("?")[0] || "/";
  return BACKEND_PROXY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isStreamRequest(pathname = "") {
  return pathname === "/api/chats/stream" || pathname.startsWith("/api/chats/stream/");
}

function canRetryMethod(method = "") {
  const normalized = method.toUpperCase();
  return normalized === "GET" || normalized === "HEAD" || normalized === "OPTIONS";
}

function isRetryableProxyError(error) {
  const code = String(error?.code || "").toUpperCase();
  const message = String(error?.message || "").toLowerCase();
  return (
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    message.includes("socket hang up") ||
    message.startsWith("upstream timeout")
  );
}

function proxyRequest(req, res) {
  if (!backendProxyUrl) {
    handle(req, res);
    return;
  }

  const targetUrl = new URL(req.url || "/", backendProxyUrl);
  const proxyTimeoutMs = isStreamRequest(targetUrl.pathname)
    ? BACKEND_PROXY_STREAM_TIMEOUT_MS
    : BACKEND_PROXY_TIMEOUT_MS;
  const forwardedFor = req.headers["x-forwarded-for"];
  const headers = {
    ...sanitizeProxyHeaders(req.headers),
    host: backendProxyUrl.host,
    connection: "close",
    "x-forwarded-host": req.headers.host || "",
    "x-forwarded-proto": "https",
    "x-forwarded-for": forwardedFor
      ? `${forwardedFor}, ${req.socket.remoteAddress || ""}`
      : req.socket.remoteAddress || "",
  };
  if (!methodHasRequestBody(req.method)) {
    delete headers["content-length"];
    delete headers["expect"];
  }

  const requestOptions = {
    protocol: targetUrl.protocol,
    hostname: targetUrl.hostname,
    port: targetUrl.port || (targetUrl.protocol === "https:" ? 443 : 80),
    path: `${targetUrl.pathname}${targetUrl.search}`,
    method: req.method,
    headers,
    ...(proxyTimeoutMs > 0 ? { timeout: proxyTimeoutMs } : {}),
    agent: false,
    ...(targetUrl.protocol === "https:"
      ? { rejectUnauthorized: BACKEND_PROXY_REJECT_UNAUTHORIZED }
      : {}),
  };
  const context = `${req.method || "GET"} ${targetUrl.pathname}${targetUrl.search}`;
  const maxAttempts =
    canRetryMethod(req.method) && !isStreamRequest(targetUrl.pathname)
      ? Math.max(1, BACKEND_PROXY_RETRY_COUNT + 1)
      : 1;
  let clientAborted = false;
  let completed = false;
  let activeProxyReq = null;

  req.on("aborted", () => {
    clientAborted = true;
    if (activeProxyReq && !activeProxyReq.destroyed) {
      activeProxyReq.destroy();
    }
  });

  res.on("close", () => {
    if (!res.writableEnded && activeProxyReq && !activeProxyReq.destroyed) {
      clientAborted = true;
      activeProxyReq.destroy();
      return;
    }
    if (res.writableEnded) {
      completed = true;
    }
  });

  const forward = (attempt) => {
    if (clientAborted || completed) {
      return;
    }

    const proxyReq = backendProxyTransport.request(
      requestOptions,
      (proxyRes) => {
        if (clientAborted || completed) {
          proxyRes.destroy();
          return;
        }
        const proxyResponseHeaders = sanitizeProxyHeaders(proxyRes.headers);
        proxyResponseHeaders.connection = "close";
        res.writeHead(proxyRes.statusCode || 502, proxyResponseHeaders);
        proxyRes.pipe(res);
      },
    );
    activeProxyReq = proxyReq;

    proxyReq.on("timeout", () => {
      proxyReq.destroy(new Error(`Upstream timeout after ${proxyTimeoutMs}ms`));
    });

    proxyReq.on("error", (error) => {
      const isUpstreamTimeout = typeof error?.message === "string"
        && error.message.startsWith("Upstream timeout");

      if (clientAborted || req.aborted || completed) {
        if (isStreamRequest(targetUrl.pathname)) {
          console.info(
            `[server] Proxy stream canceled by client (${context} -> ${targetUrl.origin})`,
          );
        }
        return;
      }

      const canRetry = !res.headersSent && attempt < maxAttempts && isRetryableProxyError(error);
      if (canRetry) {
        const nextAttempt = attempt + 1;
        console.warn(
          `[server] Proxy retry ${nextAttempt}/${maxAttempts} (${context} -> ${targetUrl.origin})`,
          { code: error?.code, message: error?.message },
        );
        setTimeout(() => forward(nextAttempt), BACKEND_PROXY_RETRY_DELAY_MS);
        return;
      }

      console.error(
        `[server] Proxy error (${context} -> ${targetUrl.origin})`,
        {
          code: error?.code,
          message: error?.message,
        },
      );
      if (!res.headersSent) {
        res.writeHead(isUpstreamTimeout ? 504 : 502, { "Content-Type": "text/plain" });
      }
      if (!res.writableEnded) {
        res.end(isUpstreamTimeout ? "Gateway Timeout" : "Bad Gateway");
      }
      completed = true;
    });

    if (methodHasRequestBody(req.method)) {
      req.pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  };

  forward(1);
}

app.prepare().then(() => {
  https.createServer(httpsOptions, (req, res) => {
    if (shouldProxyRequest(req.url || "")) {
      proxyRequest(req, res);
      return;
    }

    handle(req, res);
  }).listen(
    PORT,
    HOST,
    () => {
      console.log("HTTPS server running");
      console.log(`-> Local access: https://${LOCAL_HOSTNAME}:${PORT}`);
      const ips = getLocalIPs();
      ips.forEach((ip) => console.log(`-> LAN access: https://${ip}:${PORT}`));
      if (backendProxyUrl) {
        console.log(`-> Backend proxy: ${backendProxyUrl.origin}`);
        console.log(
          `-> Backend proxy timeout: default ${BACKEND_PROXY_TIMEOUT_MS}ms, stream ${
            BACKEND_PROXY_STREAM_TIMEOUT_MS > 0
              ? `${BACKEND_PROXY_STREAM_TIMEOUT_MS}ms`
              : "disabled"
          }`,
        );
      }
    },
  );
});
