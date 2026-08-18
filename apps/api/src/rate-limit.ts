/**
 * In-process fixed window. v1 is a single Fly Machine (Decision 19).
 * Raising min/max above 1 requires moving this to Redis (or equivalent) in
 * the same PR — a second Machine would silently split these counters.
 */
export const RATE_LIMIT_WINDOW_MS = 60_000;

export const RATE_LIMITS = {
  anonymous: 60,
  "launches:read": 600,
  "launches:write": 120,
  admin: 600,
} as const;

export type RateLimitClass = keyof typeof RATE_LIMITS;

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
};

export type RateLimiter = {
  take(bucketKey: string, limit: number, nowMs?: number): RateLimitDecision;
};

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimiterOptions = {
  windowMs?: number;
  now?: () => number;
};

export function limitForScopes(scopes: readonly string[] | undefined): number {
  if (!scopes || scopes.length === 0) return RATE_LIMITS.anonymous;
  // admin 600 so :batch promote is not stuck behind the write anti-loop 120
  if (scopes.includes("admin")) return RATE_LIMITS.admin;
  if (scopes.includes("launches:write")) return RATE_LIMITS["launches:write"];
  if (scopes.includes("launches:read")) return RATE_LIMITS["launches:read"];
  return RATE_LIMITS.anonymous;
}

export function createRateLimiter(options: RateLimiterOptions = {}): RateLimiter {
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const nowFn = options.now ?? Date.now;
  const buckets = new Map<string, Bucket>();

  function sweep(nowMs: number): void {
    if (buckets.size < 1024) return;
    for (const [key, bucket] of buckets) {
      if (nowMs >= bucket.resetAt) buckets.delete(key);
    }
  }

  return {
    take(bucketKey, limit, nowMs = nowFn()) {
      sweep(nowMs);
      let bucket = buckets.get(bucketKey);
      if (!bucket || nowMs >= bucket.resetAt) {
        bucket = { count: 0, resetAt: nowMs + windowMs };
        buckets.set(bucketKey, bucket);
      }
      bucket.count += 1;
      const remaining = Math.max(0, limit - bucket.count);
      return {
        allowed: bucket.count <= limit,
        limit,
        remaining,
        reset: Math.floor(bucket.resetAt / 1000),
      };
    },
  };
}

export const RATE_LIMIT_HEADERS = {
  limit: "X-RateLimit-Limit",
  remaining: "X-RateLimit-Remaining",
  reset: "X-RateLimit-Reset",
} as const;
