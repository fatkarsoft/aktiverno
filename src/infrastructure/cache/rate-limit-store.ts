import { randomUUID } from 'node:crypto';

/**
 * Fixed-window rate-limit counters (SPR-002-T004, docs/SECURITY.md §1).
 *
 * Each `consume` atomically counts one request for `key` and answers whether it is allowed.
 * - The shared (Redis) counter enforces limits across app instances; while it answers, its count decides.
 * - Every shared window has an id. Each instance remembers, per key, the window it last observed (id, highest
 *   count, expiry) and the requests it served while Redis was unreachable (cumulative per "offline epoch").
 * - Every shared call carries that knowledge and the counter reconciles it atomically:
 *   - offline usage is published exactly once: the counter stores, per instance epoch, how much was already
 *     added, and adds only the difference (idempotent under concurrency and retries, and independent of how
 *     far other instances advanced the count);
 *   - a key lost inside a known, unexpired window (restart/eviction) is restored to the known usage with its
 *     original expiry, under a successor window id (`<id>~`); the key records, per lost window, the highest
 *     snapshot included so far, so a higher snapshot from another instance adds only the difference and
 *     repeated snapshots add nothing;
 *   - a key created only from offline usage expires with that offline window, not a full new one.
 * - Replies from an older window never update the knowledge of a newer one.
 * - If the shared counter fails, the local knowledge alone decides (fail closed per instance). Requests seen
 *   only by other instances during an outage are not known locally — an accepted, documented limitation.
 * Redis is never a source of truth for business data; these counters are disposable.
 */
export type RateLimitRule = { window: number; max: number };
export type RateLimitDecision = { allowed: boolean; retryAfter: number | null };

/** What the calling instance knows about the key. */
export type CounterRequest = {
  windowMs: number;
  /** Last observed shared window, if still running: its id, usage excluding this instance's offline publications, time left. */
  known: { windowId: string; count: number; ttlMs: number } | null;
  /** Identifies this instance's current offline epoch. */
  publisher: string;
  /** Requests served offline by this instance in the current epoch (cumulative). */
  offline: number;
  /** Time left in the current offline epoch's window (0 when `offline` is 0). */
  offlineTtlMs: number;
};
export type WindowCount = { count: number; ttlMs: number; windowId: string; published: number };

/** Atomically reconcile `request` (see module doc) and count one request. */
export type WindowCounter = (key: string, request: CounterRequest) => Promise<WindowCount>;

export function decide(count: number, ttlMs: number, rule: RateLimitRule): RateLimitDecision {
  if (count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, Math.ceil(ttlMs / 1000)) };
}

/** In-process counter with the same contract (and algorithm) as the Redis script. */
export function createMemoryCounter(now: () => number = Date.now): WindowCounter {
  type Window = {
    count: number;
    resetAt: number;
    windowId: string;
    restored: Map<string, number>;
    published: Map<string, number>;
  };
  const windows = new Map<string, Window>();
  let operations = 0;
  let created = 0;
  return async (key, request) => {
    const at = now();
    if (++operations % 1000 === 0) {
      for (const [k, w] of windows) if (w.resetAt <= at) windows.delete(k);
    }
    const known = request.known && request.known.ttlMs > 0 ? request.known : null;
    let w = windows.get(key);
    if (!w || w.resetAt <= at) {
      const ttl = known
        ? known.ttlMs
        : request.offline > 0 && request.offlineTtlMs > 0
          ? request.offlineTtlMs
          : request.windowMs;
      w = {
        count: 0,
        resetAt: at + ttl,
        windowId: known ? `${known.windowId}~` : `m${at}-${++created}`,
        restored: new Map(),
        published: new Map(),
      };
      windows.set(key, w);
    }
    if (known && known.windowId !== w.windowId) {
      const included = w.restored.get(known.windowId) ?? 0;
      if (known.count > included) {
        w.count += known.count - included;
        w.restored.set(known.windowId, known.count);
        w.resetAt = Math.max(w.resetAt, at + known.ttlMs);
      }
    }
    const published = w.published.get(request.publisher) ?? 0;
    if (request.offline > published) {
      w.count += request.offline - published;
      w.published.set(request.publisher, request.offline);
    }
    w.count += 1;
    return {
      count: w.count,
      ttlMs: w.resetAt - at,
      windowId: w.windowId,
      published: w.published.get(request.publisher) ?? 0,
    };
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
  const instance = randomUUID();
  type Entry = {
    /** Last observed shared window (empty id = none). `shared`/`sharedPublished` come from one reply. */
    windowId: string;
    shared: number;
    sharedPublished: number;
    sharedResetAt: number;
    /** Offline requests in the current epoch (cumulative until the epoch's window ends). */
    epoch: number;
    offline: number;
    offlineResetAt: number;
    /** Primary calls in flight; an entry is never evicted while it has any. */
    pending: number;
  };
  const entries = new Map<string, Entry>();
  let operations = 0;

  const expire = (e: Entry, at: number) => {
    if (e.sharedResetAt <= at) {
      e.windowId = '';
      e.shared = 0;
      e.sharedPublished = 0;
    }
    if (e.offline > 0 && e.offlineResetAt <= at) {
      e.offline = 0;
      e.epoch += 1;
      e.sharedPublished = 0; // publications of the previous epoch are plain shared usage now
    }
  };
  const unpublished = (e: Entry) => Math.max(0, e.offline - e.sharedPublished);
  const knownResetAt = (e: Entry) => Math.max(e.windowId ? e.sharedResetAt : 0, e.offline > 0 ? e.offlineResetAt : 0);

  return {
    async consume(key, rule) {
      const fullKey = `${options.keyPrefix}${key}`;
      const windowMs = rule.window * 1000;
      const at = now();
      if (++operations % 1000 === 0) {
        for (const [k, e] of entries)
          if (e.pending === 0 && e.sharedResetAt <= at && e.offlineResetAt <= at) entries.delete(k);
      }
      let e = entries.get(fullKey);
      if (!e) {
        e = {
          windowId: '',
          shared: 0,
          sharedPublished: 0,
          sharedResetAt: 0,
          epoch: 0,
          offline: 0,
          offlineResetAt: 0,
          pending: 0,
        };
        entries.set(fullKey, e);
      }
      expire(e, at);

      if (options.primary) {
        const epoch = e.epoch;
        e.pending += 1;
        try {
          const result = await options.primary(fullKey, {
            windowMs,
            known: e.windowId
              ? { windowId: e.windowId, count: e.shared - e.sharedPublished, ttlMs: e.sharedResetAt - at }
              : null,
            publisher: `${instance}:${epoch}`,
            offline: e.offline,
            offlineTtlMs: e.offline > 0 ? e.offlineResetAt - at : 0,
          });
          // Publication credit belongs to the submitted epoch; for a newer epoch it is plain shared usage.
          const published = epoch === e.epoch ? result.published : 0;
          const resetAt = at + result.ttlMs; // measured from before the call: never later than the real expiry
          if (result.windowId === e.windowId) {
            if (result.count > e.shared) {
              e.shared = result.count;
              e.sharedPublished = published;
            }
            e.sharedResetAt = Math.max(e.sharedResetAt, resetAt);
          } else if (resetAt > e.sharedResetAt || result.windowId.startsWith(`${e.windowId}~`)) {
            // a newer window, or the restored successor of ours; replies from an older window are ignored
            e.windowId = result.windowId;
            e.shared = result.count;
            e.sharedPublished = published;
            e.sharedResetAt = resetAt;
          }
          return decide(result.count, result.ttlMs, rule);
        } catch (error) {
          options.onPrimaryError?.(error);
        } finally {
          e.pending -= 1;
        }
      }
      // Fallback: known shared usage plus offline requests not yet published.
      if (e.offline === 0) e.offlineResetAt = at + windowMs;
      e.offline += 1;
      return decide(e.shared + unpublished(e), knownResetAt(e) - at, rule);
    },
  };
}
