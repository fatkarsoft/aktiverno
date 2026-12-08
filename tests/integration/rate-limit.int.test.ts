import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { closeRedisForTests, redisClient, redisWindowCounter } from '@/infrastructure/cache/redis';
import { createRateLimitStore } from '@/infrastructure/cache/rate-limit-store';
import { db } from '@/infrastructure/database/client';
import { authRequest, randomIp, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-002-T004: auth rate limits with real Redis (and the in-process fallback when Redis is down). */
const signIn = (email: string, ip: string) =>
  authRequest('/api/auth/sign-in/email', {
    body: { email, password: 'not-the-password-123' },
    headers: { 'x-forwarded-for': ip },
  });

async function waitForRedis(url: string) {
  const client = redisClient(url);
  for (let i = 0; i < 50 && !client.isReady; i++) await new Promise((r) => setTimeout(r, 50));
  expect(client.isReady).toBe(true);
}

describe('redis window counter', () => {
  afterAll(() => closeRedisForTests());

  it('is atomic under concurrency: exactly max requests are allowed', async () => {
    const url = inject('redisUrl');
    await waitForRedis(url);
    const store = createRateLimitStore({
      keyPrefix: 'akt:test:counter:',
      primary: redisWindowCounter(redisClient(url)),
    });
    const key = `burst-${Math.random()}`;
    const decisions = await Promise.all(Array.from({ length: 50 }, () => store.consume(key, { window: 60, max: 10 })));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
    expect(decisions.filter((d) => !d.allowed).every((d) => (d.retryAfter ?? 0) > 0)).toBe(true);
  });
});

describe('auth rate limits (Redis)', () => {
  beforeAll(async () => {
    useTestAuth(inject('databaseUrl'), { redisUrl: inject('redisUrl') });
    await waitForRedis(inject('redisUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await closeRedisForTests();
    restoreAuth();
  });

  it('limits sign-in attempts per client IP (10/min) with X-Retry-After', async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await signIn(uniqueEmail(), ip)).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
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

  it('stores no email addresses in Redis keys', async () => {
    const client = createClient({ url: inject('redisUrl') });
    await client.connect();
    const keys: string[] = [];
    for await (const batch of client.scanIterator({ MATCH: 'akt:test:auth:rl:*', COUNT: 500 })) keys.push(...batch);
    await client.quit();
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.some((key) => key.includes('@'))).toBe(false);
  });
});

describe('auth rate limits when Redis is unavailable', () => {
  beforeAll(() => {
    useTestAuth(inject('databaseUrl'), { redisUrl: 'redis://127.0.0.1:1' });
  });
  afterAll(async () => {
    await db().$disconnect();
    await closeRedisForTests();
    restoreAuth();
  });

  it('keeps enforcing limits with the in-process fallback (fail closed)', async () => {
    const ip = randomIp();
    for (let i = 0; i < 10; i++) expect((await signIn(uniqueEmail(), ip)).status).toBe(401);
    expect((await signIn(uniqueEmail(), ip)).status).toBe(429);
  });
});
