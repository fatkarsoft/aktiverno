import { describe, expect, it } from 'vitest';
import { isUuid, uuidv7 } from './ids';

describe('uuidv7', () => {
  it('produces RFC 9562 version 7 UUIDs', () => {
    const id = uuidv7();
    expect(isUuid(id)).toBe(true);
    expect(id[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
  });

  it('encodes the timestamp in the first 48 bits', () => {
    const now = Date.UTC(2026, 11, 8, 10, 0, 0);
    const id = uuidv7(now + 1000); // later than any previous call in this process
    expect(parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(now + 1000);
  });

  it('is strictly increasing even within the same millisecond', () => {
    const fixed = Date.now() + 10_000;
    const ids = Array.from({ length: 1000 }, () => uuidv7(fixed));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  it('stays monotonic if the clock goes backwards', () => {
    const first = uuidv7(Date.now() + 20_000);
    const second = uuidv7(Date.now());
    expect(second > first).toBe(true);
  });
});
