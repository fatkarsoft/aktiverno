import { describe, expect, it } from 'vitest';
import { createMemoryCounter, createRateLimitStore, decide } from './rate-limit-store';

describe('decide', () => {
  it('allows up to max and reports retryAfter beyond it', () => {
    expect(decide(3, 50, { window: 60, max: 3 })).toEqual({ allowed: true, retryAfter: null });
    expect(decide(4, 50, { window: 60, max: 3 })).toEqual({ allowed: false, retryAfter: 50 });
    expect(decide(4, 0, { window: 60, max: 3 }).retryAfter).toBe(1);
  });
});

describe('memory counter', () => {
  it('counts within a window and resets after it', async () => {
    let now = 0;
    const counter = createMemoryCounter(() => now);
    expect(await counter('k', 60)).toEqual({ count: 1, ttlSeconds: 60 });
    now = 30_000;
    expect(await counter('k', 60)).toEqual({ count: 2, ttlSeconds: 30 });
    now = 60_000;
    expect(await counter('k', 60)).toEqual({ count: 1, ttlSeconds: 60 });
    expect(await counter('other', 60)).toEqual({ count: 1, ttlSeconds: 60 });
  });
});

describe('rate limit store', () => {
  const rule = { window: 60, max: 2 };

  it('prefixes keys and enforces the limit with the primary counter', async () => {
    const seen: string[] = [];
    const memory = createMemoryCounter();
    const store = createRateLimitStore({
      keyPrefix: 'akt:test:',
      primary: async (key, window) => {
        seen.push(key);
        return memory(key, window);
      },
    });
    expect((await store.consume('a', rule)).allowed).toBe(true);
    expect((await store.consume('a', rule)).allowed).toBe(true);
    expect(await store.consume('a', rule)).toEqual({ allowed: false, retryAfter: 60 });
    expect(seen[0]).toBe('akt:test:a');
  });

  it('keeps limiting locally when the primary fails (fail closed)', async () => {
    const errors: unknown[] = [];
    const store = createRateLimitStore({
      keyPrefix: '',
      primary: async () => {
        throw new Error('redis down');
      },
      onPrimaryError: (error) => errors.push(error),
    });
    const results = [];
    for (let i = 0; i < 3; i++) results.push((await store.consume('b', rule)).allowed);
    expect(results).toEqual([true, true, false]);
    expect(errors).toHaveLength(3);
  });
});

describe('backend transitions never grant a fresh budget inside a window', () => {
  const rule = { window: 60, max: 3 };

  it('stays denied when Redis fails after the budget was exhausted in Redis', async () => {
    let now = 0;
    let up = true;
    const shared = createMemoryCounter(() => now);
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (!up) throw new Error('redis down');
        return shared(key, window);
      },
    });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    up = false;
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000; // window over
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('stays denied when Redis recovers empty after the budget was exhausted locally', async () => {
    let now = 0;
    let up = false;
    const recovered = createMemoryCounter(() => now); // empty Redis after recovery
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (!up) throw new Error('redis down');
        return recovered(key, window);
      },
    });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    up = true;
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000;
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('keeps usage observed from other instances when falling back', async () => {
    let now = 0;
    const shared = createMemoryCounter(() => now);
    const storeA = createRateLimitStore({ keyPrefix: '', now: () => now, primary: shared });
    let bUp = true;
    const storeB = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (!bUp) throw new Error('redis down');
        return shared(key, window);
      },
    });
    expect((await storeA.consume('k', rule)).allowed).toBe(true); // shared 1
    expect((await storeA.consume('k', rule)).allowed).toBe(true); // shared 2
    expect((await storeB.consume('k', rule)).allowed).toBe(true); // shared 3 observed by B
    bUp = false;
    expect((await storeB.consume('k', rule)).allowed).toBe(false); // B continues from 3, not from its own 1
    now = 61_000;
    expect((await storeB.consume('k', rule)).allowed).toBe(true);
  });

  it('counts fallback requests against a partially used shared budget', async () => {
    const now = 0;
    const shared = createMemoryCounter(() => now);
    await shared('k', 60); // another instance used 1 of 3
    let up = true;
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (!up) throw new Error('redis down');
        return shared(key, window);
      },
    });
    expect((await store.consume('k', rule)).allowed).toBe(true); // shared 2 observed
    up = false;
    expect((await store.consume('k', rule)).allowed).toBe(true); // 3
    expect((await store.consume('k', rule)).allowed).toBe(false); // 4
  });

  it('keeps known usage when Redis recovers empty after a mixed online/offline sequence', async () => {
    let now = 0;
    let mode: 'up' | 'down' | 'empty' = 'up';
    const original = createMemoryCounter(() => now);
    const empty = createMemoryCounter(() => now);
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (mode === 'down') throw new Error('redis down');
        return (mode === 'up' ? original : empty)(key, window);
      },
    });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true); // exhausted in Redis
    now = 5_000;
    mode = 'down';
    expect((await store.consume('k', rule)).allowed).toBe(false); // one offline request
    now = 10_000;
    mode = 'empty'; // Redis restarted without the key
    expect((await store.consume('k', rule)).allowed).toBe(false);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 66_000; // original (0–60 s) and offline (5–65 s) windows are over
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('keeps an exhausted budget when Redis loses the key one second later', async () => {
    let now = 0;
    let lost = false;
    const original = createMemoryCounter(() => now);
    const empty = createMemoryCounter(() => now);
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: (key, window) => (lost ? empty : original)(key, window),
    });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    now = 1_000;
    lost = true;
    for (let i = 0; i < 5; i++) expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000; // original window and the recovered Redis window (started at 1 s) are over
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('expires observed shared usage at the real shared window boundary', async () => {
    let now = 0;
    let up = true;
    const shared = createMemoryCounter(() => now);
    for (let i = 0; i < 3; i++) await shared('k', 60); // another instance exhausts the window started at t=0
    now = 30_000;
    const store = createRateLimitStore({
      keyPrefix: '',
      now: () => now,
      primary: async (key, window) => {
        if (!up) throw new Error('redis down');
        return shared(key, window);
      },
    });
    expect(await store.consume('k', rule)).toEqual({ allowed: false, retryAfter: 30 }); // observed, 30 s left
    now = 61_000;
    up = false;
    expect((await store.consume('k', rule)).allowed).toBe(true); // shared window ended at 60 s
  });

  it('trusts Redis for concurrent requests in the same window (no over-blocking)', async () => {
    const shared = createMemoryCounter();
    const store = createRateLimitStore({ keyPrefix: '', primary: shared });
    const decisions = await Promise.all(Array.from({ length: 20 }, () => store.consume('k', { window: 60, max: 10 })));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
  });

  it('uses the shared count when other instances consumed the budget', async () => {
    const shared = createMemoryCounter();
    for (let i = 0; i < 3; i++) await shared('k', 60); // another instance
    const store = createRateLimitStore({ keyPrefix: '', primary: shared });
    expect(await store.consume('k', rule)).toEqual({ allowed: false, retryAfter: 60 });
  });
});
