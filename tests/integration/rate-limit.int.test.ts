import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { createClient, type RedisClientType } from 'redis';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createRateLimitStore, type WindowCounter } from '@/infrastructure/cache/rate-limit-store';
import { createRedisCounter, type RedisCounter } from '@/infrastructure/cache/redis';
import { db } from '@/infrastructure/database/client';
import { authRequest, randomIp, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-002-T004: auth rate limits with real Redis (and the local fallback when Redis is down or stalls). */
const signIn = (email: string, ip: string) =>
  authRequest('/api/auth/sign-in/email', {
    body: { email, password: 'not-the-password-123' },
    headers: { 'x-forwarded-for': ip },
  });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** First consume creates the connection; wait until the counter answers from Redis. */
async function warmUp(counter: ReturnType<typeof createRedisCounter>) {
  for (let i = 0; i < 50; i++) {
    try {
      await counter.counter('akt:test:warmup', {
        windowMs: 5_000,
        known: null,
        publisher: 'warmup',
        offline: 0,
        offlineTtlMs: 0,
      });
      return;
    } catch {
      await sleep(50);
    }
  }
  throw new Error('redis did not become ready');
}

/** Runs `body` with a warmed-up counter and a raw client; both are always closed. */
async function withRedis(body: (redis: RedisCounter, raw: RedisClientType) => Promise<void>) {
  const redis = createRedisCounter(inject('redisUrl'));
  const raw: RedisClientType = createClient({ url: inject('redisUrl') });
  try {
    await raw.connect();
    await warmUp(redis);
    await body(redis, raw);
  } finally {
    await redis.close();
    raw.destroy();
  }
}

describe('redis window counter', () => {
  it('is atomic under concurrency: exactly max requests are allowed', () =>
    withRedis(async (redis) => {
      const store = createRateLimitStore({ keyPrefix: 'akt:test:counter:', primary: redis.counter });
      const key = `burst-${Math.random()}`;
      const decisions = await Promise.all(
        Array.from({ length: 50 }, () => store.consume(key, { window: 60, max: 10 })),
      );
      expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
      expect(decisions.filter((d) => !d.allowed).every((d) => (d.retryAfter ?? 0) > 0)).toBe(true);
    }));

  it('keeps a nearly expired window exact (millisecond expiry) and starts a fresh one after it', () =>
    withRedis(async (redis) => {
      const store = createRateLimitStore({ keyPrefix: 'akt:test:expiry:', primary: redis.counter });
      const key = `exp-${Math.random()}`;
      const rule = { window: 1, max: 1 };
      expect((await store.consume(key, rule)).allowed).toBe(true);
      await sleep(500); // < 1 s left: a second-resolution TTL would round to 0
      expect((await store.consume(key, rule)).allowed).toBe(false);
      await sleep(600); // Redis window over
      expect((await store.consume(key, rule)).allowed).toBe(true);
    }));

  it('keeps the offline window expiry when Redis recovers', () =>
    withRedis(async (redis) => {
      let up = false;
      const primary: WindowCounter = async (key, request) => {
        if (!up) throw new Error('redis down');
        return redis.counter(key, request);
      };
      const store = createRateLimitStore({ keyPrefix: `akt:test:offline:${Math.random()}:`, primary });
      const rule = { window: 1, max: 1 };
      const started = Date.now();
      expect((await store.consume('k', rule)).allowed).toBe(true); // offline, window ends at ~1 s
      await sleep(500);
      up = true;
      expect((await store.consume('k', rule)).allowed).toBe(false); // published into a key ending with the offline window
      await sleep(Math.max(0, 1100 - (Date.now() - started)));
      expect((await store.consume('k', rule)).allowed).toBe(true);
    }));

  it('restores known usage after the key is lost and publishes offline usage exactly once', () =>
    withRedis(async (redis, raw) => {
      let up = true;
      const primary: WindowCounter = async (key, request) => {
        if (!up) throw new Error('redis down');
        return redis.counter(key, request);
      };
      const prefix = `akt:test:restore:${Math.random()}:`;
      const a = createRateLimitStore({ keyPrefix: prefix, primary });
      const b = createRateLimitStore({ keyPrefix: prefix, primary });
      const rule = { window: 60, max: 3 };
      for (let i = 0; i < 2; i++) expect((await a.consume('k', rule)).allowed).toBe(true);
      up = false;
      expect((await a.consume('k', rule)).allowed).toBe(true); // served offline: 3 of 3
      await raw.del(`${prefix}k`); // Redis loses the key (restart/eviction)
      up = true;
      const burst = await Promise.all(Array.from({ length: 3 }, () => a.consume('k', rule)));
      expect(burst.every((d) => !d.allowed)).toBe(true);
      expect((await b.consume('k', rule)).allowed).toBe(false); // B sees A's restored usage
      // 2 known + 1 offline (published once) + 3 burst + 1 from B
      expect(Number(await raw.hGet(`${prefix}k`, 'c'))).toBe(7);
      const ttl = await raw.pTTL(`${prefix}k`);
      expect(ttl).toBeGreaterThan(55_000);
      expect(ttl).toBeLessThanOrEqual(60_000); // restored usage keeps its original window
    }));

  it('reconciles a higher snapshot of a lost window from another instance', () =>
    withRedis(async (redis, raw) => {
      const prefix = `akt:test:snapshots:${Math.random()}:`;
      const a = createRateLimitStore({ keyPrefix: prefix, primary: redis.counter });
      const b = createRateLimitStore({ keyPrefix: prefix, primary: redis.counter });
      const rule = { window: 60, max: 3 };
      expect((await a.consume('k', rule)).allowed).toBe(true); // A observes 1
      expect((await b.consume('k', rule)).allowed).toBe(true); // B observes 2
      expect((await b.consume('k', rule)).allowed).toBe(true); // B observes 3
      await raw.del(`${prefix}k`);
      expect((await a.consume('k', rule)).allowed).toBe(true); // A restores 1 → 2
      expect((await b.consume('k', rule)).allowed).toBe(false); // B adds its higher snapshot: 2 + 2 + 1 = 5
      expect((await a.consume('k', rule)).allowed).toBe(false);
      expect(Number(await raw.hGet(`${prefix}k`, 'c'))).toBe(6); // repeated snapshots are not added again
    }));

  it('bounds outstanding work when Redis stalls on an open connection, then recovers', async () => {
    // TCP proxy in front of the real Redis that can stop relaying replies without closing connections.
    const target = new URL(inject('redisUrl'));
    const state = { stalled: false, sockets: new Set<Socket>() };
    const proxy = createServer((client) => {
      state.sockets.add(client);
      client.on('close', () => state.sockets.delete(client));
      const upstream = connect(Number(target.port || 6379), target.hostname);
      client.on('data', (chunk) => upstream.write(chunk));
      upstream.on('data', (chunk) => {
        if (!state.stalled) client.write(chunk);
      });
      client.on('close', () => upstream.destroy());
      upstream.on('close', () => client.destroy());
      client.on('error', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const proxied = new URL(target);
    proxied.hostname = '127.0.0.1';
    proxied.port = String((proxy.address() as AddressInfo).port);

    const redis = createRedisCounter(proxied.toString(), { commandTimeoutMs: 200, reconnectCooldownMs: 300 });
    const store = createRateLimitStore({ keyPrefix: 'akt:test:stall:', primary: redis.counter });
    try {
      await warmUp(redis);
      state.stalled = true;
      const started = Date.now();
      const decisions = await Promise.all(
        Array.from({ length: 30 }, () => store.consume('k', { window: 60, max: 100 })),
      );
      expect(Date.now() - started).toBeLessThan(1500); // every request answered via the local fallback
      expect(decisions.every((d) => d.allowed)).toBe(true);
      await sleep(100);
      expect(state.sockets.size).toBe(0); // stalled connection was destroyed, pending commands released

      state.stalled = false;
      await sleep(400); // cooldown
      await warmUp(redis); // a fresh connection answers again
      expect(redis.connectionsCreated()).toBeLessThanOrEqual(3);
      expect(state.sockets.size).toBe(1);

      // Shutdown is bounded even if Redis stalls with no command pending.
      state.stalled = true;
      const closing = Date.now();
      await redis.close();
      expect(Date.now() - closing).toBeLessThan(1000);
      await sleep(100);
      expect(state.sockets.size).toBe(0);
      await redis.close(); // repeated close is safe
    } finally {
      await redis.close();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });
});

describe('auth rate limits (Redis)', () => {
  beforeAll(() => useTestAuth(inject('databaseUrl'), { redisUrl: inject('redisUrl') }));
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  it('limits sign-in attempts per client IP (10/min) with X-Retry-After', async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await signIn(uniqueEmail(), ip)).status);
    expect(statuses.every((s) => s === 401)).toBe(true);
    const limited = await signIn(uniqueEmail(), ip);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('x-retry-after'))).toBeGreaterThan(0);
    expect((await signIn(uniqueEmail(), randomIp())).status).toBe(401); // other clients unaffected
  });

  it('limits sign-in attempts per email across IPs (10 per 15 min)', async () => {
    const email = uniqueEmail();
    for (let i = 0; i < 10; i++) expect((await signIn(email, randomIp())).status).toBe(401);
    const limited = await signIn(email, randomIp());
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(limited.headers.get('x-retry-after'))).toBeGreaterThan(0);
  });

  it('limits password reset requests per email (3 per 15 min)', async () => {
    const email = uniqueEmail();
    const request = () =>
      authRequest('/api/auth/request-password-reset', { body: { email, redirectTo: '/reset-password' } });
    for (let i = 0; i < 3; i++) expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(429);
  });

  it('stores counters in Redis without email addresses in keys', async () => {
    const client = createClient({ url: inject('redisUrl') });
    const keys: string[] = [];
    try {
      await client.connect();
      for await (const batch of client.scanIterator({ MATCH: 'akt:test:auth:rl:*', COUNT: 500 })) keys.push(...batch);
    } finally {
      client.destroy();
    }
    expect(keys.some((key) => key.includes(':email:'))).toBe(true);
    expect(keys.some((key) => key.includes('@'))).toBe(false);
  });
});

describe('auth rate limits when Redis is unavailable', () => {
  beforeAll(() => useTestAuth(inject('databaseUrl'), { redisUrl: 'redis://127.0.0.1:1' }));
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  it('keeps enforcing limits with the local counter (fail closed)', async () => {
    const ip = randomIp();
    for (let i = 0; i < 10; i++) expect((await signIn(uniqueEmail(), ip)).status).toBe(401);
    expect((await signIn(uniqueEmail(), ip)).status).toBe(429);
  });
});
