import { describe, expect, it } from 'vitest';
import {
  createMemoryCounter,
  createRateLimitStore,
  decide,
  type CounterRequest,
  type WindowCount,
  type WindowCounter,
} from './rate-limit-store';

const req = (over: Partial<CounterRequest> = {}): CounterRequest => ({
  windowMs: 60_000,
  known: null,
  publisher: 'test',
  offline: 0,
  offlineTtlMs: 0,
  ...over,
});

/** A primary that can be switched off, swapped, or made to hold its replies until released. */
function controllable(initial: WindowCounter) {
  const state = { counter: initial as WindowCounter | null, hold: false, failHeld: false };
  const held: Array<() => void> = [];
  const primary: WindowCounter = async (key, request) => {
    if (!state.counter) throw new Error('redis down');
    const result: WindowCount = await state.counter(key, request); // counted now…
    if (state.hold) await new Promise<void>((release) => held.push(release)); // …reply delivered later
    if (state.failHeld) throw new Error('reply lost'); // …or never (e.g. timeout)
    return result;
  };
  return { state, primary, held };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('decide', () => {
  it('allows up to max and reports retryAfter beyond it', () => {
    expect(decide(3, 50_000, { window: 60, max: 3 })).toEqual({ allowed: true, retryAfter: null });
    expect(decide(4, 49_001, { window: 60, max: 3 })).toEqual({ allowed: false, retryAfter: 50 });
    expect(decide(4, 0, { window: 60, max: 3 }).retryAfter).toBe(1);
  });
});

describe('memory counter', () => {
  it('counts within a window and resets after it', async () => {
    let now = 0;
    const counter = createMemoryCounter(() => now);
    expect(await counter('k', req())).toMatchObject({ count: 1, ttlMs: 60_000 });
    now = 30_000;
    expect(await counter('k', req())).toMatchObject({ count: 2, ttlMs: 30_000 });
    now = 60_000;
    expect(await counter('k', req())).toMatchObject({ count: 1, ttlMs: 60_000 });
  });

  it('restores a lost key from the known window with its remaining lifetime', async () => {
    const counter = createMemoryCounter(() => 0);
    const restored = await counter('k', req({ known: { windowId: 'w1', count: 3, ttlMs: 20_000 } }));
    expect(restored).toEqual({ count: 4, ttlMs: 20_000, windowId: 'w1~', published: 0 });
    // the same knowledge sent again (concurrent request, retry) is not added twice
    expect((await counter('k', req({ known: { windowId: 'w1', count: 3, ttlMs: 20_000 } }))).count).toBe(5);
  });

  it('adds known usage once to a window recreated without that knowledge', async () => {
    const counter = createMemoryCounter(() => 0);
    await counter('k', req({ publisher: 'b' })); // B recreated the key: 1
    const merged = await counter('k', req({ known: { windowId: 'old', count: 3, ttlMs: 90_000 } }));
    expect(merged).toMatchObject({ count: 5, ttlMs: 90_000 });
    expect((await counter('k', req({ known: { windowId: 'old', count: 3, ttlMs: 90_000 } }))).count).toBe(6);
  });

  it('adds only the difference when a higher snapshot of the same lost window arrives', async () => {
    const counter = createMemoryCounter(() => 0);
    await counter('k', req({ known: { windowId: 'w1', count: 1, ttlMs: 20_000 } })); // 1 + 1
    expect((await counter('k', req({ known: { windowId: 'w1', count: 3, ttlMs: 20_000 } }))).count).toBe(5);
    expect((await counter('k', req({ known: { windowId: 'w1', count: 3, ttlMs: 20_000 } }))).count).toBe(6);
  });

  it('starts a key created from offline usage with the offline window, not a full one', async () => {
    const counter = createMemoryCounter(() => 0);
    expect(await counter('k', req({ offline: 3, offlineTtlMs: 30_000 }))).toMatchObject({ count: 4, ttlMs: 30_000 });
  });

  it('publishes offline usage per publisher exactly once', async () => {
    const counter = createMemoryCounter(() => 0);
    await counter('k', req({ publisher: 'b' })); // 1
    expect(await counter('k', req({ publisher: 'a', offline: 3 }))).toMatchObject({ count: 5, published: 3 });
    expect(await counter('k', req({ publisher: 'a', offline: 3 }))).toMatchObject({ count: 6, published: 3 });
    expect(await counter('k', req({ publisher: 'a', offline: 4 }))).toMatchObject({ count: 8, published: 4 });
  });
});

describe('rate limit store', () => {
  const rule = { window: 60, max: 2 };

  it('prefixes keys and enforces the limit with the primary counter', async () => {
    const seen: string[] = [];
    const memory = createMemoryCounter();
    const store = createRateLimitStore({
      keyPrefix: 'akt:test:',
      primary: async (key, request) => {
        seen.push(key);
        return memory(key, request);
      },
    });
    expect((await store.consume('ip:1', rule)).allowed).toBe(true);
    expect((await store.consume('ip:1', rule)).allowed).toBe(true);
    const third = await store.consume('ip:1', rule);
    expect(third.allowed).toBe(false);
    expect(third.retryAfter).toBeGreaterThan(0);
    expect(seen.every((k) => k === 'akt:test:ip:1')).toBe(true);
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
    expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    expect(errors).toHaveLength(3);
  });
});

describe('backend transitions never grant a fresh budget inside a window', () => {
  const rule = { window: 60, max: 3 };

  it('stays denied when Redis fails after the budget was exhausted in Redis', async () => {
    let now = 0;
    const c = controllable(createMemoryCounter(() => now));
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    c.state.counter = null;
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000;
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('stays denied when Redis recovers empty after the budget was exhausted locally', async () => {
    let now = 0;
    const c = controllable(createMemoryCounter(() => now));
    c.state.counter = null;
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    c.state.counter = createMemoryCounter(() => now);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 61_000;
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('keeps usage observed from other instances when falling back', async () => {
    let now = 0;
    const shared = createMemoryCounter(() => now);
    const a = createRateLimitStore({ keyPrefix: '', now: () => now, primary: shared });
    const cb = controllable(shared);
    const b = createRateLimitStore({ keyPrefix: '', now: () => now, primary: cb.primary });
    expect((await a.consume('k', rule)).allowed).toBe(true);
    expect((await a.consume('k', rule)).allowed).toBe(true);
    expect((await b.consume('k', rule)).allowed).toBe(true); // shared 3 observed by B
    cb.state.counter = null;
    expect((await b.consume('k', rule)).allowed).toBe(false); // B continues from 3, not from its own 1
    now = 61_000;
    expect((await b.consume('k', rule)).allowed).toBe(true);
  });

  it('counts fallback requests against a partially used shared budget', async () => {
    const shared = createMemoryCounter(() => 0);
    await shared('k', req({ publisher: 'other' })); // another instance used 1 of 3
    const c = controllable(shared);
    const store = createRateLimitStore({ keyPrefix: '', now: () => 0, primary: c.primary });
    expect((await store.consume('k', rule)).allowed).toBe(true); // shared 2 observed
    c.state.counter = null;
    expect((await store.consume('k', rule)).allowed).toBe(true); // 3
    expect((await store.consume('k', rule)).allowed).toBe(false); // 4
  });

  it('keeps known usage when Redis recovers empty after a mixed online/offline sequence', async () => {
    let now = 0;
    const c = controllable(createMemoryCounter(() => now));
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true); // exhausted in Redis
    now = 5_000;
    c.state.counter = null;
    expect((await store.consume('k', rule)).allowed).toBe(false); // one offline request
    now = 10_000;
    c.state.counter = createMemoryCounter(() => now); // Redis restarted without the key
    expect((await store.consume('k', rule)).allowed).toBe(false);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 66_000; // original (0–60 s) and offline (5–65 s) windows are over
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('keeps an exhausted budget when Redis loses the key one second later', async () => {
    let now = 0;
    const c = controllable(createMemoryCounter(() => now));
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) expect((await store.consume('k', rule)).allowed).toBe(true);
    now = 1_000;
    c.state.counter = createMemoryCounter(() => now);
    for (let i = 0; i < 5; i++) expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 60_000; // the restored key keeps the original window
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('denies a concurrent burst after Redis loses an exhausted key, whatever the reply order', async () => {
    const c = controllable(createMemoryCounter());
    const store = createRateLimitStore({ keyPrefix: '', primary: c.primary });
    for (let i = 0; i < 3; i++) await store.consume('k', rule);
    c.state.counter = createMemoryCounter();
    c.state.hold = true;
    const burst = Array.from({ length: 3 }, () => store.consume('k', rule));
    await tick();
    c.held.reverse().forEach((release) => release());
    expect((await Promise.all(burst)).map((d) => d.allowed)).toEqual([false, false, false]);
  });

  it('publishes offline usage to other instances on recovery', async () => {
    const shared = createMemoryCounter();
    const ca = controllable(shared);
    ca.state.counter = null;
    const a = createRateLimitStore({ keyPrefix: '', primary: ca.primary });
    const b = createRateLimitStore({ keyPrefix: '', primary: shared });
    for (let i = 0; i < 3; i++) expect((await a.consume('k', rule)).allowed).toBe(true); // served offline by A
    ca.state.counter = shared; // Redis back, empty
    expect((await a.consume('k', rule)).allowed).toBe(false); // A publishes its 3 offline requests
    expect((await b.consume('k', rule)).allowed).toBe(false);
    expect((await shared('k', req({ publisher: 'probe' }))).count).toBe(6); // 3 + A + B + probe
  });

  it('publishes offline usage even when other instances advanced Redis meanwhile', async () => {
    const big = { window: 60, max: 10 };
    const shared = createMemoryCounter();
    const ca = controllable(shared);
    const a = createRateLimitStore({ keyPrefix: '', primary: ca.primary });
    const b = createRateLimitStore({ keyPrefix: '', primary: shared });
    expect((await a.consume('k', big)).allowed).toBe(true); // A observes 1
    ca.state.counter = null;
    for (let i = 0; i < 3; i++) expect((await a.consume('k', big)).allowed).toBe(true); // 3 offline
    for (let i = 0; i < 6; i++) expect((await b.consume('k', big)).allowed).toBe(true); // Redis at 7; 10 served
    ca.state.counter = shared;
    const recovery = await Promise.all([a.consume('k', big), a.consume('k', big)]); // concurrent publication
    expect(recovery.map((d) => d.allowed)).toEqual([false, false]);
    expect((await b.consume('k', big)).allowed).toBe(false);
    expect((await shared('k', req({ publisher: 'probe' }))).count).toBe(14); // 7 + 3 once + 2 + B + probe
  });

  it('does not discard offline usage added while an older recovery reply was in flight', async () => {
    const six = { window: 60, max: 6 };
    const shared = createMemoryCounter();
    const c = controllable(shared);
    c.state.counter = null;
    const store = createRateLimitStore({ keyPrefix: '', primary: c.primary });
    for (let i = 0; i < 3; i++) await store.consume('k', six); // 3 offline
    c.state.counter = shared;
    c.state.hold = true;
    const first = store.consume('k', six); // counts 4 (publishes 3)
    const second = store.consume('k', six); // counts 5
    await tick();
    c.held.shift()?.();
    expect((await first).allowed).toBe(true);
    c.state.counter = null; // intervening request served offline: 6 accepted so far
    expect((await store.consume('k', six)).allowed).toBe(true);
    c.state.counter = shared;
    c.held.shift()?.();
    expect((await second).allowed).toBe(true);
    c.state.hold = false;
    expect((await store.consume('k', six)).allowed).toBe(false); // publishes the intervening request: 7
  });

  it('lets a lower-snapshot instance restore first without hiding a higher snapshot', async () => {
    const shared = createMemoryCounter();
    const c = controllable(shared);
    const a = createRateLimitStore({ keyPrefix: '', primary: c.primary });
    const b = createRateLimitStore({ keyPrefix: '', primary: c.primary });
    expect((await a.consume('k', rule)).allowed).toBe(true); // A observes 1
    expect((await b.consume('k', rule)).allowed).toBe(true); // B observes 2
    expect((await b.consume('k', rule)).allowed).toBe(true); // B observes 3
    c.state.counter = createMemoryCounter(); // key lost
    expect((await a.consume('k', rule)).allowed).toBe(true); // A restores 1 → 2
    expect((await b.consume('k', rule)).allowed).toBe(false); // B adds 2 more: 5
    expect((await a.consume('k', rule)).allowed).toBe(false); // A follows the restored window: 6
  });

  it('keeps the offline window expiry when Redis recovers', async () => {
    let now = 0;
    const c = controllable(createMemoryCounter(() => now));
    c.state.counter = null;
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) await store.consume('k', rule); // exhausted offline at t=0
    now = 30_000;
    c.state.counter = createMemoryCounter(() => now);
    expect((await store.consume('k', rule)).allowed).toBe(false);
    now = 60_000; // original window boundary
    expect((await store.consume('k', rule)).allowed).toBe(true);
  });

  it('does not credit a delayed publication to a newer offline epoch', async () => {
    const six = { window: 60, max: 6 };
    let now = 0;
    const shared = createMemoryCounter(() => now);
    const c = controllable(shared);
    c.state.counter = null;
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    for (let i = 0; i < 3; i++) await store.consume('k', six); // epoch 0: 3 offline, window ends at 60 s
    now = 30_000;
    await shared('k', req({ publisher: 'other' })); // another instance starts a window at 30 s: 1
    now = 59_900;
    c.state.counter = shared;
    c.state.hold = true;
    const delayed = store.consume('k', six); // publishes 3: count 5, published 3 (reply held)
    await tick();
    now = 60_001;
    c.state.counter = null;
    expect((await store.consume('k', six)).allowed).toBe(true); // epoch 1: 1 offline
    c.held.shift()?.();
    await delayed;
    expect((await store.consume('k', six)).allowed).toBe(false); // shared 5 + 2 unpublished in epoch 1 = 7
  });

  it('keeps one entry per key while primary calls are in flight (no eviction mid-burst)', async () => {
    const c = controllable(createMemoryCounter());
    c.state.hold = true;
    const store = createRateLimitStore({ keyPrefix: '', primary: c.primary });
    const big = { window: 60, max: 1000 };
    const burst = Array.from({ length: 1500 }, () => store.consume('k', big)); // crosses the 1000-op cleanup
    await tick();
    c.state.failHeld = true; // replies fail: every request falls back to the same entry
    c.state.counter = null;
    c.held.forEach((release) => release());
    await Promise.all(burst);
    expect((await store.consume('k', { window: 60, max: 1500 })).allowed).toBe(false); // 1501 known, one budget
  });

  it('ignores a late reply from an expired window', async () => {
    let now = 59_900;
    const shared = createMemoryCounter(() => now);
    for (let i = 0; i < 2; i++) await shared('k', req({ publisher: 'other', windowMs: 60_000 })); // window ends 119.9 s
    const c = controllable(shared);
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    now = 119_800;
    c.state.hold = true;
    const late = store.consume('k', rule); // old window: count 3, 100 ms left
    await tick();
    now = 120_000;
    c.state.hold = false;
    expect((await store.consume('k', rule)).allowed).toBe(true); // new window: 1
    c.held.shift()?.();
    expect((await late).allowed).toBe(true);
    c.state.counter = null; // the fallback continues from the new window (1), not from the stale 3
    expect((await store.consume('k', rule)).allowed).toBe(true); // 2
    expect((await store.consume('k', rule)).allowed).toBe(true); // 3
    expect((await store.consume('k', rule)).allowed).toBe(false);
  });

  it('expires observed shared usage at the real shared window boundary', async () => {
    let now = 0;
    const shared = createMemoryCounter(() => now);
    for (let i = 0; i < 3; i++) await shared('k', req({ publisher: 'other' })); // window started at t=0
    now = 30_000;
    const c = controllable(shared);
    const store = createRateLimitStore({ keyPrefix: '', now: () => now, primary: c.primary });
    expect(await store.consume('k', rule)).toEqual({ allowed: false, retryAfter: 30 }); // observed, 30 s left
    now = 61_000;
    c.state.counter = null;
    expect((await store.consume('k', rule)).allowed).toBe(true); // shared window ended at 60 s
  });

  it('trusts Redis for concurrent requests in the same window (no over-blocking)', async () => {
    const store = createRateLimitStore({ keyPrefix: '', primary: createMemoryCounter() });
    const decisions = await Promise.all(Array.from({ length: 20 }, () => store.consume('k', { window: 60, max: 10 })));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
  });

  it('uses the shared count when other instances consumed the budget', async () => {
    const shared = createMemoryCounter();
    for (let i = 0; i < 3; i++) await shared('k', req({ publisher: 'other' })); // another instance
    const store = createRateLimitStore({ keyPrefix: '', primary: shared });
    expect((await store.consume('k', rule)).allowed).toBe(false);
  });
});
