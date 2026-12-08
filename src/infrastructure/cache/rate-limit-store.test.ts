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
