/**
 * Fixed-window rate-limit counters (SPR-002-T004, docs/SECURITY.md §1).
 *
 * Each `consume` atomically counts one request for `key` and answers whether it is allowed.
 * - The shared (Redis) counter enforces limits across app instances.
 * - While Redis answers, its count decides (exact across instances and under concurrency). Each instance also
 *   remembers the highest shared count it observed and the requests it served while Redis was unreachable.
 * - Switching backends therefore never grants a fresh budget inside a window: when Redis fails, the instance
 *   continues from the last known shared usage; when Redis returns (even empty), requests served offline are
 *   added to the shared count.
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

export function createRateLimitStore(options: {
  keyPrefix: string;
  primary?: WindowCounter;
  onPrimaryError?: (error: unknown) => void;
  now?: () => number;
}): RateLimitStore {
  const now = options.now ?? Date.now;
  /**
   * Local view of each window:
   * - `shared`: highest shared (Redis) count observed in this window;
   * - `offline`: requests this instance counted while the shared counter was unavailable (not in Redis).
   */
  const windows = new Map<string, { shared: number; offline: number; resetAt: number }>();
  let operations = 0;

  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      const at = now();
      if (++operations % 1000 === 0) {
        for (const [k, w] of windows) if (w.resetAt <= at) windows.delete(k);
      }
      let entry = windows.get(fullKey);
      if (!entry || entry.resetAt <= at) {
        entry = { shared: 0, offline: 0, resetAt: at + rule.window * 1000 };
        windows.set(fullKey, entry);
      }

      if (options.primary) {
        try {
          const result = await options.primary(fullKey, rule.window);
          entry.shared = Math.max(entry.shared, result.count);
          entry.resetAt = Math.max(entry.resetAt, at + result.ttlSeconds * 1000);
          // Shared count is exact across instances; add requests that were served while Redis was unreachable.
          const count = result.count + entry.offline;
          return decide(count, Math.ceil((entry.resetAt - at) / 1000), rule);
        } catch (error) {
          options.onPrimaryError?.(error);
        }
      }
      // Fallback: continue from the last known shared usage plus this instance's offline requests.
      entry.offline += 1;
      return decide(entry.shared + entry.offline, Math.ceil((entry.resetAt - at) / 1000), rule);
    },
  };
}
