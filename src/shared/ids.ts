import { randomBytes } from 'node:crypto';

/**
 * UUID version 7 (RFC 9562): 48-bit Unix milliseconds + random bits. Time-ordered IDs keep
 * B-tree indexes compact (TD-011). Implemented locally to avoid a dependency.
 *
 * Monotonic within a process: if several IDs are generated in the same millisecond, the random
 * tail is incremented so that IDs still sort in creation order.
 */
let lastTimestamp = -1;
let lastTail: Buffer | undefined;

export function uuidv7(now: number = Date.now()): string {
  let tail: Buffer;
  if (now <= lastTimestamp && lastTail) {
    now = lastTimestamp;
    tail = incrementTail(lastTail);
  } else {
    tail = randomBytes(10);
  }
  lastTimestamp = now;
  lastTail = tail;

  const bytes = Buffer.alloc(16);
  bytes.writeUIntBE(now, 0, 6);
  tail.copy(bytes, 6);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 9562 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function incrementTail(previous: Buffer): Buffer {
  const next = Buffer.from(previous);
  for (let i = next.length - 1; i >= 0; i--) {
    // Byte 0 of the tail carries the version nibble and byte 2 the variant bits; incrementing the
    // whole tail as an integer keeps ordering, and the version/variant bits are re-applied afterwards.
    next[i] = (next[i]! + 1) & 0xff;
    if (next[i] !== 0) break;
  }
  return next;
}

/** Test helper: forget the monotonic state so each test controls the clock independently. */
export function resetUuidv7StateForTests(): void {
  lastTimestamp = -1;
  lastTail = undefined;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: string): boolean => UUID_PATTERN.test(value);
