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
 * Atomic consume — same algorithm as `createMemoryCounter` (see rate-limit-store.ts). The key is a hash:
 * `c` count, `w` window id, `r:<id>` highest snapshot of lost window <id> included, `p:<publisher>` offline
 * usage published. Millisecond expiry (PTTL/PEXPIRE) keeps a nearly expired window exact.
 * KEYS[1] = key; ARGV = windowMs, knownWindowId ('' = none), knownCount, knownTtlMs, publisher, offline, offlineTtlMs.
 */
const CONSUME_SCRIPT = `
local key = KEYS[1]
local knownId = ARGV[2]
local knownCount = tonumber(ARGV[3])
local knownTtl = tonumber(ARGV[4])
local offline = tonumber(ARGV[6])
local offlineTtl = tonumber(ARGV[7])
if knownTtl <= 0 then knownId = '' end
local ttl = redis.call('PTTL', key)
local id
if ttl <= 0 then
  redis.call('DEL', key)
  if knownId ~= '' then
    id = knownId .. '~'
    ttl = knownTtl
  else
    local now = redis.call('TIME')
    id = now[1] .. string.format('%06d', tonumber(now[2]))
    if offline > 0 and offlineTtl > 0 then ttl = offlineTtl else ttl = tonumber(ARGV[1]) end
  end
  redis.call('HSET', key, 'c', 0, 'w', id)
else
  id = redis.call('HGET', key, 'w')
end
if knownId ~= '' and knownId ~= id then
  local field = 'r:' .. knownId
  local included = tonumber(redis.call('HGET', key, field) or '0')
  if knownCount > included then
    redis.call('HINCRBY', key, 'c', knownCount - included)
    redis.call('HSET', key, field, knownCount)
    if knownTtl > ttl then ttl = knownTtl end
  end
end
local pfield = 'p:' .. ARGV[5]
local published = tonumber(redis.call('HGET', key, pfield) or '0')
local delta = 0
if offline > published then
  delta = offline - published
  published = offline
  redis.call('HSET', key, pfield, offline)
end
local count = redis.call('HINCRBY', key, 'c', delta + 1)
redis.call('PEXPIRE', key, ttl)
return { count, ttl, id, published }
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

  const counter: WindowCounter = async (key, request) => {
    const redis = connection();
    if (!redis?.isReady) throw new Error('redis not ready');
    try {
      const reply = await withTimeout(
        redis.eval(CONSUME_SCRIPT, {
          keys: [key],
          arguments: [
            String(request.windowMs),
            request.known?.windowId ?? '',
            String(request.known?.count ?? 0),
            String(Math.max(0, Math.floor(request.known?.ttlMs ?? 0))),
            request.publisher,
            String(request.offline),
            String(Math.max(0, Math.floor(request.offlineTtlMs))),
          ],
        }),
        commandTimeoutMs,
      );
      const [count, ttlMs, windowId, published] = reply as [number, number, string, number];
      return { count: Number(count), ttlMs: Number(ttlMs), windowId: String(windowId), published: Number(published) };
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
