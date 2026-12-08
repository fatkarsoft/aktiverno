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

  it('keeps limiting with the in-process fallback when the primary fails (fail closed)', async () => {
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

  function switchablePrimary(now: () => number) {
    const shared = createMemoryCounter(now);
    const state = { up: true, empty: false };
    let wiped = createMemoryCounter(now);
    return {
      state,
      primary: async (key: string, window: number) => {
        if (!state.up) throw new Error('redis down');
        if (state.empty) {
          // Simulates a recovered Redis that lost its counters.
          state.empty = false;
          wiped = createMemoryCounter(now);
        }
        return state.empty ? wiped(key, window) : shared(key, window);
      },
      useWiped: () => {
        state.empty = true;
      },
      wiped: () => wiped,
    };
  }

  it('stays denied when Redis fails after the budget was exhausted in Redis', async () => {
    let now = 0;
    const p = switchablePrimary(() => now);
    const store = createRateLimitStore({ keyPrefix: '', primary: p.primary, local: createMemoryCounter(() => now) });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    p.state.up = false;
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000; // window over
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('stays denied when Redis recovers empty after the budget was exhausted locally', async () => {
    let now = 0;
    let primaryUp = false;
    const recovered = createMemoryCounter(() => now); // empty Redis after recovery
    const store = createRateLimitStore({
      keyPrefix: '',
      primary: async (key, window) => {
        if (!primaryUp) throw new Error('redis down');
        return recovered(key, window);
      },
      local: createMemoryCounter(() => now),
    });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    primaryUp = true;
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000;
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('uses the shared count when other instances consumed the budget', async () => {
    const shared = createMemoryCounter();
    for (let i = 0; i < 3; i++) await shared('k', 60); // another instance
    const store = createRateLimitStore({ keyPrefix: '', primary: shared });
    expect(await store.consume('k', rule)).toEqual({ allowed: false, retryAfter: 60 });
  });
});
