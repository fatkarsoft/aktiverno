import { describe, expect, it } from 'vitest';
import { daySlots, freeUnits, occupancy, rentalIssues, sellableFromResources, sessionRemaining } from './availability';

const h = (hours: number) => hours * 3_600_000;

describe('availability', () => {
  it('extends the occupied range by preparation and buffer', () => {
    expect(occupancy(h(10), h(11), 15, 30)).toEqual({ start: h(10) - 15 * 60_000, end: h(11) + 30 * 60_000 });
  });

  it('counts free units at the busiest instant of the range', () => {
    const busy = [
      { start: h(9), end: h(12), quantity: 3 }, // maintenance
      { start: h(11), end: h(13), quantity: 2 },
    ];
    expect(freeUnits(10, busy, { start: h(10), end: h(11) })).toBe(7);
    expect(freeUnits(10, busy, { start: h(10), end: h(14) })).toBe(5); // 11:00–12:00 both
    expect(freeUnits(10, busy, { start: h(13), end: h(14) })).toBe(10); // half-open: ends at 13:00
    expect(freeUnits(2, busy, { start: h(11), end: h(12) })).toBe(0);
  });

  it('derives sellable participants or resources from the requirements', () => {
    expect(sellableFromResources('PARTICIPANT', [])).toBeNull();
    expect(
      sellableFromResources('PARTICIPANT', [
        { mode: 'PER_PARTICIPANT', quantity: 1, groupSize: null, free: 12 }, // harnesses
        { mode: 'PER_GROUP', quantity: 1, groupSize: 4, free: 2 }, // jeeps of 4
        { mode: 'PER_BOOKING', quantity: 1, groupSize: null, free: 1 }, // a guide per booking
      ]),
    ).toBe(8);
    expect(
      sellableFromResources('PARTICIPANT', [
        { mode: 'PER_PARTICIPANT', quantity: 1, groupSize: null, free: 12 },
        { mode: 'PER_BOOKING', quantity: 1, groupSize: null, free: 0 },
      ]),
    ).toBe(0);
    expect(
      sellableFromResources('RESOURCE', [
        { mode: 'PER_UNIT', quantity: 2, groupSize: null, free: 9 }, // two helmets per ATV… a pool needed twice per unit
      ]),
    ).toBe(4);
  });

  it('combines the session cap with what resources allow', () => {
    expect(sessionRemaining(null, 0, null)).toBeNull();
    expect(sessionRemaining(20, 5, null)).toBe(15);
    expect(sessionRemaining(20, 5, 8)).toBe(8);
    expect(sessionRemaining(null, 0, 8)).toBe(8);
    expect(sessionRemaining(4, 6, 8)).toBe(0);
  });

  it('checks rentals against duration, opening ranges and start steps', () => {
    const rules = {
      minMinutes: 60,
      maxMinutes: 180,
      stepMinutes: 15,
      openingHours: [
        { weekday: 1, open: '09:00', close: '12:00' },
        { weekday: 1, open: '13:00', close: '24:00' },
      ],
    };
    expect(rentalIssues(rules, '2026-12-14T13:15', '2026-12-14T14:45', 1)).toEqual([]);
    expect(rentalIssues(rules, '2026-12-14T13:10', '2026-12-14T14:40', 1)).toEqual(['START_NOT_ON_STEP']);
    expect(rentalIssues(rules, '2026-12-14T11:00', '2026-12-14T13:30', 1)).toEqual(['OUTSIDE_OPENING_HOURS']); // lunch break
    expect(rentalIssues(rules, '2026-12-14T09:00', '2026-12-14T09:30', 1)).toEqual(['DURATION_TOO_SHORT']);
    expect(rentalIssues(rules, '2026-12-14T13:00', '2026-12-14T17:00', 1)).toEqual(['DURATION_TOO_LONG']);
    expect(rentalIssues(rules, '2026-12-15T10:00', '2026-12-15T11:00', 2)).toEqual(['OUTSIDE_OPENING_HOURS']);
    expect(rentalIssues(rules, '2026-12-14T22:00', '2026-12-15T00:00', 1)).toEqual([]); // until midnight
    // 00:00 two days later is a multi-day range, not "until midnight"
    expect(rentalIssues(rules, '2026-12-14T22:00', '2026-12-16T00:00', 1)).toEqual([
      'DURATION_TOO_LONG',
      'OUTSIDE_OPENING_HOURS',
    ]);
    expect(rentalIssues({ ...rules, stepMinutes: null }, '2026-12-14T13:00', '2026-12-14T14:00', 1)).toEqual([
      'RENTAL_RULES_MISSING',
    ]);
  });

  it('lists the start times of a day every duration within the opening ranges (ADR-0015)', () => {
    const hours = [
      { weekday: 3, open: '09:00', close: '12:30' },
      { weekday: 3, open: '22:00', close: '24:00' },
      { weekday: 4, open: '10:00', close: '11:00' },
    ];
    expect(daySlots(hours, 3, 60)).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
      { start: '11:00', end: '12:00' },
      { start: '22:00', end: '23:00' },
      { start: '23:00', end: '24:00' },
    ]);
    expect(daySlots(hours, 4, 90)).toEqual([]);
    expect(daySlots(hours, 1, 60)).toEqual([]);
    expect(daySlots(null, 3, 60)).toEqual([]);
    expect(daySlots(hours, 3, null)).toEqual([]);
  });
});
