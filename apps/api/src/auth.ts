import type { Context, Next } from "hono";
import type { ApiKeyRow, KeyStore } from "./key-store.js";
import {
  hashApiKey,
  isRawApiKey,
  parseBearer,
  verifyApiKey,
  type ApiKeyScope,
} from "./keys.js";
import {
  RATE_LIMIT_HEADERS,
  limitForScopes,
  type RateLimiter,
} from "./rate-limit.js";
import { isPublicSitePath } from "./spa.js";

export type AuthRuntime = {
  pepper: string;
  keyStore: KeyStore;
  limiter: RateLimiter;
  now: () => Date;
};

/** Per-route scopes. The tag is not an "or"; admin is not a write superset. */
export function requiredScope(method: string, path: string): ApiKeyScope | null {
  if (path.startsWith("/v1/admin/")) return "admin";
  if (method === "POST" && path === "/v1/internal/launches:batch") return "admin";
  if (method === "POST" && path === "/v1/internal/launches/merge") return "admin";
  if (
    method === "PATCH" &&
    /^\/v1\/internal\/launches\/[^/]+\/summary\/[^/]+$/.test(path)
  ) {
    return "admin";
  }
  if (path.startsWith("/v1/internal/")) return "launches:write";
  return null;
}

/**
 * Fly documents X-Forwarded-For as client-spoofable and sets Fly-Client-IP
 * to the connecting socket. Do not trust XFF / X-Real-IP for the anonymous
 * bucket — rotating the leftmost hop would mint a new 60/min window.
 */
export function clientIp(c: Context): string {
  const fly = c.req.header("fly-client-ip")?.trim();
  if (fly) return fly;
  return "unknown";
}

export async function lookupApiKey(
  runtime: AuthRuntime,
  raw: string,
): Promise<ApiKeyRow | null> {
  if (!runtime.pepper || !isRawApiKey(raw)) return null;
  const digest = hashApiKey(runtime.pepper, raw);
  const row = await runtime.keyStore.findByHash(digest);
  if (!row || row.revokedAt) return null;
  if (!verifyApiKey(runtime.pepper, raw, row.keyHash)) return null;
  return row;
}

function applyRateLimitHeaders(c: Context, decision: { limit: number; remaining: number; reset: number }): void {
  c.header(RATE_LIMIT_HEADERS.limit, String(decision.limit));
  c.header(RATE_LIMIT_HEADERS.remaining, String(decision.remaining));
  c.header(RATE_LIMIT_HEADERS.reset, String(decision.reset));
}

export type GateOptions = {
  /** Public tree must 404 writers, not 401, so skip scope enforcement there. */
  enforceScopes: boolean;
};

export function createGate(runtime: AuthRuntime, options: GateOptions) {
  return async function gate(c: Context, next: Next) {
    if (c.req.method === "GET" && isPublicSitePath(c.req.path)) {
      await next();
      return;
    }

    const raw = parseBearer(c.req.header("authorization"));
    let key: ApiKeyRow | null = null;
    let invalidBearer = false;
    if (raw !== null) {
      key = await lookupApiKey(runtime, raw);
      invalidBearer = key === null;
    }

    const limit = limitForScopes(key?.scopes);
    const bucketKey = key ? `key:${key.id}` : `ip:${clientIp(c)}`;
    const decision = runtime.limiter.take(bucketKey, limit);
    applyRateLimitHeaders(c, decision);

    if (!decision.allowed) {
      return c.json({ error: "too_many_requests" }, 429);
    }

    if (invalidBearer) {
      const writerPath =
        c.req.path.startsWith("/v1/internal/") || c.req.path.startsWith("/v1/admin/");
      // Public tree is not bound: 404, not 401, so writers are not leaked as auth.
      if (!options.enforceScopes && writerPath) {
        await next();
        return;
      }
      return c.json({ error: "unauthorized" }, 401);
    }

    if (key) {
      c.set("apiKey", key);
      void runtime.keyStore.touchLastUsed(key.id, runtime.now()).catch(() => {
        // last_used_at is telemetry; do not fail the request
      });
    }

    if (options.enforceScopes) {
      const scope = requiredScope(c.req.method, c.req.path);
      if (scope) {
        if (!key) {
          return c.json({ error: "unauthorized" }, 401);
        }
        if (!key.scopes.includes(scope)) {
          return c.json({ error: "forbidden" }, 403);
        }
      }
    }

    await next();
  };
}
