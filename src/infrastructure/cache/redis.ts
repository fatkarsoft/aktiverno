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

  const counter: WindowCounter = async (key, windowSeconds) => {
    const redis = connection();
    if (!redis?.isReady) throw new Error('redis not ready');
    try {
      const [count, , ttl] = await withTimeout(
        redis.multi().incr(key).expire(key, windowSeconds, 'NX').ttl(key).exec(),
        commandTimeoutMs,
      );
      return { count: Number(count), ttlSeconds: Number(ttl) > 0 ? Number(ttl) : windowSeconds };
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
