/**
 * Fixed-window rate-limit counters (SPR-002-T004, docs/SECURITY.md §1).
 *
 * Each `consume` atomically counts one request for `key` and answers whether it is allowed.
 * - The shared (Redis) counter enforces limits across app instances.
 * - A local in-process counter ALWAYS counts as well, and the decision uses the higher of the two counts.
 *   So switching backends never grants a fresh budget inside a window: when Redis fails, the local count
 *   already holds this instance's requests; when Redis comes back empty, the local count still applies.
 * - If the shared counter fails, the local one alone decides (fail closed per instance). Requests seen only
 *   by other instances during an outage are not known locally — an accepted, documented limitation.
 * Redis is never a source of truth for business data; these counters are disposable.
 */
export type RateLimitRule = { window: number; max: number };
export type RateLimitDecision = { allowed: boolean; retryAfter: number | null };
export type WindowCount = { count: number; ttlSeconds: number };

/** Atomically increment `key` in a window of `windowSeconds`; returns the new count and remaining TTL. */
export type WindowCounter = (key: string, windowSeconds: number) => Promise<WindowCount>;

export function decide(count: number, ttlSeconds: number, rule: RateLimitRule): RateLimitDecision {
  if (count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, ttlSeconds) };
}

/** In-process counter. Expired windows are pruned lazily. */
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

/** The stricter of two observations of the same window. */
function stricter(a: WindowCount, b: WindowCount | undefined): WindowCount {
  if (!b) return a;
  if (b.count > a.count) return b;
  if (b.count === a.count) return { count: a.count, ttlSeconds: Math.max(a.ttlSeconds, b.ttlSeconds) };
  return a;
}

export function createRateLimitStore(options: {
  keyPrefix: string;
  primary?: WindowCounter;
  local?: WindowCounter;
  onPrimaryError?: (error: unknown) => void;
}): RateLimitStore {
  const local = options.local ?? createMemoryCounter();
  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      const localCount = await local(fullKey, rule.window);
      let shared: WindowCount | undefined;
      if (options.primary) {
        try {
          shared = await options.primary(fullKey, rule.window);
        } catch (error) {
          options.onPrimaryError?.(error);
        }
      }
      const effective = stricter(localCount, shared);
      return decide(effective.count, effective.ttlSeconds, rule);
    },
  };
}
