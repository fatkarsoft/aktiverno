import { createClient, type RedisClientType } from 'redis';
import { logger } from '@/infrastructure/logging/logger';
import type { WindowCounter } from './rate-limit-store';

/**
 * Redis-backed fixed-window counter (TD-030) with bounded failure behaviour:
 * - commands fail fast while disconnected (no offline queue);
 * - each command has a deadline; on the first timeout the connection is destroyed, which rejects all
 *   pending commands, so a connected-but-stalled server cannot accumulate outstanding work;
 * - a new connection is created on demand, at most once per `reconnectCooldownMs`; until it is ready,
 *   callers get an immediate error and use their local fallback.
 */
export type RedisCounterOptions = {
  commandTimeoutMs?: number;
  reconnectCooldownMs?: number;
};

export type RedisCounter = {
  counter: WindowCounter;
  /** Number of client connections created so far (diagnostics/tests). */
  connectionsCreated(): number;
  close(): Promise<void>;
};

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RedisTimeoutError()), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error: unknown) => (clearTimeout(timer), reject(error)),
    );
  });

class RedisTimeoutError extends Error {
  constructor() {
    super('redis command timed out');
  }
}

/**
 * Atomic consume (see WindowCounter): millisecond expiry (PTTL/PX) so a nearly expired window keeps exactly
 * its remaining lifetime; a missing or non-expiring key starts a full window (or the floor's window when
 * restoring known usage); a count below the floor is raised
 * to it and its expiry extended to at least the floor's.
 * KEYS[1] = key; ARGV = windowMs, floorCount, floorTtlMs.
 */
const CONSUME_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local ttl = redis.call('PTTL', KEYS[1])
local floor = tonumber(ARGV[2])
local floorTtl = tonumber(ARGV[3])
if ttl <= 0 then
  count = 0
  if floor > 0 and floorTtl > 0 then ttl = floorTtl else ttl = tonumber(ARGV[1]) end
end
if count < floor then
  count = floor
  if floorTtl > ttl then ttl = floorTtl end
end
count = count + 1
redis.call('SET', KEYS[1], count, 'PX', ttl)
return { count, ttl }
`;

export function createRedisCounter(url: string, options: RedisCounterOptions = {}): RedisCounter {
  const commandTimeoutMs = options.commandTimeoutMs ?? 500;
  const reconnectCooldownMs = options.reconnectCooldownMs ?? 5000;
  let client: RedisClientType | undefined;
  let createdAt = 0;
  let created = 0;
  let lastErrorLog = 0;
  let closed = false;
  let closing: RedisClientType | undefined;

  const logThrottled = (error: unknown) => {
    if (Date.now() - lastErrorLog > 30_000) {
      lastErrorLog = Date.now();
      logger.warn({ event: 'redis.error', err: error }, 'redis unavailable');
    }
  };

  const drop = () => {
    const current = client;
    client = undefined;
    current?.destroy();
  };

  const connection = (): RedisClientType | undefined => {
    if (closed) return undefined;
    const now = Date.now();
    // A client that never became ready (e.g. stalled handshake) is replaced after the cooldown.
    if (client && !client.isReady && now - createdAt > reconnectCooldownMs) drop();
    if (!client && now - createdAt > reconnectCooldownMs) {
      createdAt = now;
      created += 1;
      const fresh: RedisClientType = createClient({
        url,
        disableOfflineQueue: true,
        socket: { connectTimeout: 1000, reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 5000) },
      });
      fresh.on('error', logThrottled);
      fresh.connect().catch(logThrottled);
      client = fresh;
    }
    return client;
  };

  const counter: WindowCounter = async (key, windowMs, floor) => {
    const redis = connection();
    if (!redis?.isReady) throw new Error('redis not ready');
    try {
      const reply = await withTimeout(
        redis.eval(CONSUME_SCRIPT, {
          keys: [key],
          arguments: [String(windowMs), String(floor.count), String(Math.max(0, Math.ceil(floor.ttlMs)))],
        }),
        commandTimeoutMs,
      );
      const [count, ttlMs] = reply as [number, number];
      return { count: Number(count), ttlMs: Number(ttlMs) };
    } catch (error) {
      if (error instanceof RedisTimeoutError && client === redis) drop(); // releases pending commands
      throw error;
    }
  };

  return {
    counter,
    connectionsCreated: () => created,
    /**
     * Bounded shutdown: QUIT gets `commandTimeoutMs * 2`, then the socket is always destroyed (QUIT marks the
     * client as not open before its reply arrives, so `isOpen` cannot be used to decide). Repeated calls retry
     * the destroy for a client whose shutdown is still pending.
     */
    async close() {
      closed = true;
      const current = client ?? closing;
      client = undefined;
      if (!current) return;
      closing = current;
      if (current.isReady) await withTimeout(current.quit(), commandTimeoutMs * 2).catch(() => {});
      try {
        current.destroy();
      } catch {
        // already closed
      }
      if (closing === current) closing = undefined;
    },
  };
}
