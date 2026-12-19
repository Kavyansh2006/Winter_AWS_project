export type HttpResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded?: boolean;
};

export const MAX_BODY_BYTES = 16 * 1024;

export function parseRequestPath(rawUrl: string): {
  pathname: string;
  searchParams: URLSearchParams;
} {
  const safe = rawUrl && rawUrl.startsWith("/") ? rawUrl : "/" + (rawUrl || "");
  const parsed = new URL(safe, "http://fogroute.local");
  return { pathname: parsed.pathname, searchParams: parsed.searchParams };
}

export function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string {
  if (!headers) return "";
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] ?? "" : v ?? "";
    }
  }
  return "";
}

export function extractBearerToken(
  headers: Record<string, string | string[] | undefined> | undefined,
): string {
  const auth = getHeader(headers, "authorization").trim();
  const match = /^Bearer\s+(\S+)$/i.exec(auth);
  return match ? match[1] : "";
}

export function decodeRequestBody(
  body: string | undefined | null,
  isBase64Encoded = false,
): string {
  if (!body) return "";
  if (!isBase64Encoded) return body;
  return Buffer.from(body, "base64").toString("utf8");
}

export function corsHeaders(allowedOrigin?: string): Record<string, string> {
  if (!allowedOrigin || !allowedOrigin.trim()) return {};
  return {
    "access-control-allow-origin": allowedOrigin.trim(),
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "Content-Type,Authorization",
    vary: "Origin",
  };
}

export function jsonResponse(
  value: unknown,
  statusCode = 200,
  extraHeaders: Record<string, string> = {},
): HttpResponse {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
    body: JSON.stringify(value),
  };
}

const MIME_MAP: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

export function contentTypeForPath(path: string): string {
  if (path === "/") return "text/html; charset=utf-8";
  const dot = path.lastIndexOf(".");
  const ext = dot >= 0 ? path.slice(dot).toLowerCase() : "";
  return MIME_MAP[ext] ?? "application/octet-stream";
}

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

/**
 * Best-effort in-memory sliding-window limiter for local dev and warm Lambda
 * containers. Complement with API Gateway stage throttling in production.
 */
export class SimpleRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly hits = new Map<string, number[]>();

  constructor(maxRequests = 60, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs = Date.now()): RateLimitResult {
    const bucket = key || "anonymous";
    const cutoff = nowMs - this.windowMs;
    const recent = (this.hits.get(bucket) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - nowMs) / 1000),
      );
      this.hits.set(bucket, recent);
      return { allowed: false, retryAfterSeconds };
    }
    recent.push(nowMs);
    this.hits.set(bucket, recent);

    if (this.hits.size > 500) {
      for (const [k, times] of this.hits) {
        if (!times.some((ts) => ts > cutoff)) this.hits.delete(k);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
