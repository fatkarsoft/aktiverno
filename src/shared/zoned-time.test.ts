import { describe, expect, it } from 'vitest';
import { utcToWallTime, wallTimeToUtc } from './zoned-time';

describe('zoned wall time', () => {
  it('converts Istanbul (UTC+3, no DST) both ways', () => {
    expect(wallTimeToUtc('2026-12-10T09:00', 'Europe/Istanbul')?.toISOString()).toBe('2026-12-10T06:00:00.000Z');
    expect(utcToWallTime(new Date('2026-12-10T06:00:00Z'), 'Europe/Istanbul')).toBe('2026-12-10T09:00');
  });

  it('handles DST zones on both sides of the change', () => {
    expect(wallTimeToUtc('2026-01-15T12:00', 'Europe/Berlin')?.toISOString()).toBe('2026-01-15T11:00:00.000Z');
    expect(wallTimeToUtc('2026-07-15T12:00', 'Europe/Berlin')?.toISOString()).toBe('2026-07-15T10:00:00.000Z');
    // gap (02:00→03:00 on 2026-03-29): moved forward by the gap → 03:30 CEST = 01:30Z
    expect(wallTimeToUtc('2026-03-29T02:30', 'Europe/Berlin')?.toISOString()).toBe('2026-03-29T01:30:00.000Z');
    // repeated hour (03:00→02:00 on 2026-10-25): the earlier occurrence, 02:30 CEST = 00:30Z
    expect(wallTimeToUtc('2026-10-25T02:30', 'Europe/Berlin')?.toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(utcToWallTime(new Date('2026-10-25T01:30:00Z'), 'Europe/Berlin')).toBe('2026-10-25T02:30'); // second occurrence
  });

  it('rejects malformed or impossible dates', () => {
    expect(wallTimeToUtc('2026-02-30T10:00', 'UTC')).toBeNull();
    expect(wallTimeToUtc('2026-12-10 10:00', 'UTC')).toBeNull();
    expect(wallTimeToUtc('2026-12-10T24:00', 'UTC')).toBeNull();
  });
});
