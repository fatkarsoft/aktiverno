import { beforeEach, describe, expect, it } from 'vitest';
import { isUuid, resetUuidv7StateForTests, uuidv7 } from './ids';

// Every test uses an explicit clock and fresh generator state (no dependence on the real date or test order).
const T0 = Date.UTC(2030, 0, 1, 0, 0, 0);
const timestampOf = (id: string) => parseInt(id.replaceAll('-', '').slice(0, 12), 16);

beforeEach(() => resetUuidv7StateForTests());

describe('uuidv7', () => {
  it('produces RFC 9562 version 7 UUIDs', () => {
    const id = uuidv7(T0);
    expect(isUuid(id)).toBe(true);
    expect(id[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(id[19]);
  });

  it('encodes the timestamp in the first 48 bits', () => {
    expect(timestampOf(uuidv7(T0))).toBe(T0);
    expect(timestampOf(uuidv7(T0 + 1000))).toBe(T0 + 1000);
  });

  it('is strictly increasing even within the same millisecond', () => {
    const ids = Array.from({ length: 1000 }, () => uuidv7(T0));
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    expect(ids.every(isUuid)).toBe(true);
  });

  it('stays monotonic if the clock goes backwards', () => {
    const first = uuidv7(T0 + 5000);
    const second = uuidv7(T0);
    expect(second > first).toBe(true);
    expect(timestampOf(second)).toBe(T0 + 5000);
  });

  it('works with the real clock', () => {
    expect(isUuid(uuidv7())).toBe(true);
  });
});
