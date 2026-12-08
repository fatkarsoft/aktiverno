/**
 * Fixed-window rate-limit counters (SPR-002-T004, docs/SECURITY.md §4).
 *
 * Each `consume` atomically counts one request for `key` and answers whether it is allowed.
 * Redis is used when available (shared across app instances); if Redis is not configured or fails,
 * an in-process store takes over so limits stay enforced ("fail closed" for auth endpoints).
 * Redis is never a source of truth for business data — these counters are disposable.
 */
export type RateLimitRule = { window: number; max: number };
export type RateLimitDecision = { allowed: boolean; retryAfter: number | null };

/** Atomically increment `key` in a window of `windowSeconds`; returns the new count and remaining TTL. */
export type WindowCounter = (key: string, windowSeconds: number) => Promise<{ count: number; ttlSeconds: number }>;

export function decide(count: number, ttlSeconds: number, rule: RateLimitRule): RateLimitDecision {
  if (count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, ttlSeconds) };
}

/** In-process fallback counter. Expired windows are pruned lazily. */
export function createMemoryCounter(now: () => number = Date.now): WindowCounter {
  const windows = new Map<string, { count: number; resetAt: number }>();
  let operations = 0;
  return async (key, windowSeconds) => {
    const at = now();
    if (++operations % 1000 === 0) {
      for (const [k, w] of windows) if (w.resetAt <= at) windows.delete(k);
    }
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= at) {
      entry = { count: 0, resetAt: at + windowSeconds * 1000 };
      windows.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, ttlSeconds: Math.ceil((entry.resetAt - at) / 1000) };
  };
}

export type RateLimitStore = { consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> };

export function createRateLimitStore(options: {
  keyPrefix: string;
  primary?: WindowCounter;
  fallback?: WindowCounter;
  onPrimaryError?: (error: unknown) => void;
}): RateLimitStore {
  const fallback = options.fallback ?? createMemoryCounter();
  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      if (options.primary) {
        try {
          const { count, ttlSeconds } = await options.primary(fullKey, rule.window);
          return decide(count, ttlSeconds, rule);
        } catch (error) {
          options.onPrimaryError?.(error);
        }
      }
      const { count, ttlSeconds } = await fallback(fullKey, rule.window);
      return decide(count, ttlSeconds, rule);
    },
  };
}
