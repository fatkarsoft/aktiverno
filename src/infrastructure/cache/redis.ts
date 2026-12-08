import { createClient, type RedisClientType } from 'redis';
import { logger } from '@/infrastructure/logging/logger';
import type { WindowCounter } from './rate-limit-store';

/**
 * Shared Redis client (TD-030). Commands fail fast while disconnected (no offline queue), so callers
 * can fall back instead of hanging; the client keeps reconnecting in the background.
 */
const COMMAND_TIMEOUT_MS = 500;

const clients = new Map<string, RedisClientType>();
let lastErrorLog = 0;

/** One client per URL for the process lifetime. */
export function redisClient(url: string): RedisClientType {
  let client = clients.get(url);
  if (!client) {
    client = createClient({
      url,
      disableOfflineQueue: true,
      socket: { connectTimeout: 1000, reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 5000) },
    });
    client.on('error', (error: unknown) => {
      // Throttled: a down Redis must not flood the logs.
      if (Date.now() - lastErrorLog > 30_000) {
        lastErrorLog = Date.now();
        logger.warn({ event: 'redis.error', err: error }, 'redis unavailable');
      }
    });
    client.connect().catch(() => {}); // reconnect strategy keeps trying
    clients.set(url, client);
  }
  return client;
}

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('redis timeout')), ms))]);

/** Atomic fixed-window counter: INCR + EXPIRE NX + TTL in one MULTI transaction. */
export function redisWindowCounter(redis: RedisClientType): WindowCounter {
  return async (key, windowSeconds) => {
    if (!redis.isReady) throw new Error('redis not ready');
    const [count, , ttl] = await withTimeout(
      redis.multi().incr(key).expire(key, windowSeconds, 'NX').ttl(key).exec(),
      COMMAND_TIMEOUT_MS,
    );
    return { count: Number(count), ttlSeconds: Number(ttl) > 0 ? Number(ttl) : windowSeconds };
  };
}

/** Test helper. */
export async function closeRedisForTests(): Promise<void> {
  const all = [...clients.values()];
  clients.clear();
  // quit() waits for pending replies, so only ready clients use it; connecting/down clients are destroyed.
  await Promise.all(all.map((c) => (c.isReady ? c.quit().catch(() => c.destroy()) : Promise.resolve(c.destroy()))));
}
