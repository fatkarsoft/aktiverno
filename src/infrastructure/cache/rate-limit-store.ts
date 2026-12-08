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
   * Local knowledge per key, with explicit expiries:
   * - shared: highest shared (Redis) count observed in the current shared window, expiring when Redis says it does;
   * - offline: requests served while Redis was unreachable, in their own local window.
   */
  type Entry = {
    shared: number;
    sharedResetAt: number;
    /** Requests issued up to this sequence number were sent before `shared` was observed. */
    sharedObservedThrough: number;
    offline: number;
    offlineResetAt: number;
  };
  const entries = new Map<string, Entry>();
  let operations = 0;
  let sequence = 0;

  const expire = (entry: Entry, at: number) => {
    if (entry.sharedResetAt <= at) entry.shared = 0;
    if (entry.offlineResetAt <= at) entry.offline = 0;
  };

  const retryAfter = (entry: Entry, at: number) =>
    Math.ceil(
      (Math.max(entry.shared > 0 ? entry.sharedResetAt : 0, entry.offline > 0 ? entry.offlineResetAt : 0) - at) / 1000,
    );

  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      const at = now();
      const seq = ++sequence;
      if (++operations % 1000 === 0) {
        for (const [k, e] of entries) if (e.sharedResetAt <= at && e.offlineResetAt <= at) entries.delete(k);
      }
      let entry = entries.get(fullKey);
      if (!entry) {
        entry = { shared: 0, sharedResetAt: 0, sharedObservedThrough: 0, offline: 0, offlineResetAt: 0 };
        entries.set(fullKey, entry);
      }
      expire(entry, at);

      if (options.primary) {
        try {
          const result = await options.primary(fullKey, rule.window);
          const resetAt = at + result.ttlSeconds * 1000;
          // Within one Redis window the counter only grows. A request sent after a higher count was observed
          // that receives a lower count means Redis lost the key (restart/eviction/failover): keep the known
          // usage until the observed window ends. Requests sent before that observation may legitimately
          // return lower counts (concurrent replies arrive out of order), so they trust Redis.
          const lostCounter =
            entry.shared > 0 &&
            entry.sharedResetAt > at &&
            seq > entry.sharedObservedThrough &&
            result.count < entry.shared;
          if (lostCounter) {
            entry.shared += 1; // this request adds to the known usage
          } else {
            entry.shared = entry.sharedResetAt > at ? Math.max(entry.shared, result.count) : result.count;
            entry.sharedResetAt = resetAt;
          }
          entry.sharedObservedThrough = sequence;
          const count = (lostCounter ? entry.shared : result.count) + entry.offline;
          return decide(count, retryAfter(entry, at), rule);
        } catch (error) {
          options.onPrimaryError?.(error);
        }
      }
      // Fallback: continue from the observed shared usage plus requests served offline.
      if (entry.offline === 0) entry.offlineResetAt = at + rule.window * 1000;
      entry.offline += 1;
      return decide(entry.shared + entry.offline, retryAfter(entry, at), rule);
    },
  };
}
