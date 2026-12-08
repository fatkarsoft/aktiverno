/**
 * Fixed-window rate-limit counters (SPR-002-T004, docs/SECURITY.md §1).
 *
 * Each `consume` atomically counts one request for `key` and answers whether it is allowed.
 * - The shared (Redis) counter enforces limits across app instances; while it answers, its count decides.
 * - Every shared increment carries a floor: the usage this instance knows about for the key (the highest shared
 *   count it observed in the still-running window plus requests it served while Redis was unreachable). The
 *   counter raises itself to that floor atomically before counting. So a Redis restart/eviction never grants a
 *   fresh budget inside a known window, and usage served offline is published to all instances on recovery.
 *   The floor is idempotent (max, not add), so concurrent requests and retries never double-count.
 * - If the shared counter fails, the local knowledge alone decides (fail closed per instance). Requests seen
 *   only by other instances during an outage are not known locally — an accepted, documented limitation.
 * Redis is never a source of truth for business data; these counters are disposable.
 */
export type RateLimitRule = { window: number; max: number };
export type RateLimitDecision = { allowed: boolean; retryAfter: number | null };
export type WindowCount = { count: number; ttlMs: number };
/** Known usage the counter must not fall below, valid for `ttlMs` more milliseconds. */
export type CounterFloor = { count: number; ttlMs: number };

/**
 * Atomically: if the key is missing, start a window of `windowMs` (or of `floor.ttlMs` when restoring a floor); if its count is below `floor.count`, raise it
 * to the floor and extend its expiry to at least `floor.ttlMs`; then increment. Returns the new count and the
 * remaining window in milliseconds.
 */
export type WindowCounter = (key: string, windowMs: number, floor: CounterFloor) => Promise<WindowCount>;

export function decide(count: number, ttlMs: number, rule: RateLimitRule): RateLimitDecision {
  if (count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, Math.ceil(ttlMs / 1000)) };
}

/** In-process counter with the same contract as the Redis counter. Expired windows are pruned lazily. */
export function createMemoryCounter(now: () => number = Date.now): WindowCounter {
  const windows = new Map<string, { count: number; resetAt: number }>();
  let operations = 0;
  return async (key, windowMs, floor) => {
    const at = now();
    if (++operations % 1000 === 0) {
      for (const [k, w] of windows) if (w.resetAt <= at) windows.delete(k);
    }
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= at) {
      // A key recreated only to restore known usage keeps that usage's window.
      entry = { count: 0, resetAt: at + (floor.count > 0 && floor.ttlMs > 0 ? floor.ttlMs : windowMs) };
      windows.set(key, entry);
    }
    if (entry.count < floor.count) {
      entry.count = floor.count;
      entry.resetAt = Math.max(entry.resetAt, at + floor.ttlMs);
    }
    entry.count += 1;
    return { count: entry.count, ttlMs: entry.resetAt - at };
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
   * - shared: highest shared count observed, until the shared window ends (measured from before the call, so
   *   it never outlives the real Redis window);
   * - offline: requests served while Redis was unreachable and not yet published to it, in their own window.
   */
  type Entry = { shared: number; sharedResetAt: number; offline: number; offlineResetAt: number };
  const entries = new Map<string, Entry>();
  let operations = 0;

  const expire = (entry: Entry, at: number) => {
    if (entry.sharedResetAt <= at) entry.shared = 0;
    if (entry.offlineResetAt <= at) entry.offline = 0;
  };
  const knownResetAt = (entry: Entry) =>
    Math.max(entry.shared > 0 ? entry.sharedResetAt : 0, entry.offline > 0 ? entry.offlineResetAt : 0);

  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      const windowMs = rule.window * 1000;
      const at = now();
      if (++operations % 1000 === 0) {
        for (const [k, e] of entries) if (e.sharedResetAt <= at && e.offlineResetAt <= at) entries.delete(k);
      }
      let entry = entries.get(fullKey);
      if (!entry) {
        entry = { shared: 0, sharedResetAt: 0, offline: 0, offlineResetAt: 0 };
        entries.set(fullKey, entry);
      }
      expire(entry, at);

      if (options.primary) {
        const offline = entry.offline;
        const known = entry.shared + offline;
        const floor = { count: known, ttlMs: known > 0 ? knownResetAt(entry) - at : 0 };
        try {
          const result = await options.primary(fullKey, windowMs, floor);
          // The reply includes the floor, so offline usage counted so far is now published.
          entry.offline = Math.max(0, entry.offline - offline);
          entry.shared = Math.max(entry.shared, result.count);
          entry.sharedResetAt = Math.max(entry.sharedResetAt, at + result.ttlMs);
          return decide(result.count + entry.offline, result.ttlMs, rule);
        } catch (error) {
          options.onPrimaryError?.(error);
        }
      }
      // Fallback: continue from the observed shared usage plus requests served offline.
      if (entry.offline === 0) entry.offlineResetAt = at + windowMs;
      entry.offline += 1;
      return decide(entry.shared + entry.offline, knownResetAt(entry) - at, rule);
    },
  };
}
