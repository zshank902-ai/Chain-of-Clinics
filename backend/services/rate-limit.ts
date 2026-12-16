import { NextResponse } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as unknown as {
  rateLimitStore?: Map<string, Bucket>;
};

const store = globalForRateLimit.rateLimitStore ?? new Map<string, Bucket>();
if (!globalForRateLimit.rateLimitStore) {
  globalForRateLimit.rateLimitStore = store;
}

const MAX_STORE_ENTRIES = 2000;

function pruneExpired(now: number): void {
  if (store.size < MAX_STORE_ENTRIES) return;
  for (const [k, bucket] of store.entries()) {
    if (bucket.resetAt <= now) {
      store.delete(k);
    }
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "local";
}

export function checkRateLimit(
  key: string,
  maxAttempts: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = store.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (bucket) store.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordRateLimitFailure(key: string, windowMs: number): void {
  const now = Date.now();
  pruneExpired(now);
  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  existing.count += 1;
}

export function clearRateLimit(key: string): void {
  store.delete(key);
}

/** Returns a 429 response when a key exceeds maxAttempts, or null if allowed. */
export function guardRateLimit(
  key: string,
  maxAttempts: number,
  message = "Too many failed attempts. Please wait a few minutes and try again."
): NextResponse | null {
  const { allowed, retryAfterSec } = checkRateLimit(key, maxAttempts);
  if (allowed) return null;
  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSec) },
    }
  );
}
