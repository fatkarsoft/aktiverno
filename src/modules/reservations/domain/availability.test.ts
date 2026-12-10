import { describe, expect, it } from 'vitest';
import { daySlots, freeUnits, slotAt } from './availability';

describe('availability', () => {
  it('counts free units at the busiest instant of the range', () => {
    const busy = [
      { start: 0, end: 10, quantity: 2 },
      { start: 5, end: 15, quantity: 1 },
    ];
    expect(freeUnits(5, busy, { start: 0, end: 20 })).toBe(2);
    expect(freeUnits(5, busy, { start: 10, end: 20 })).toBe(4);
    expect(freeUnits(1, busy, { start: 0, end: 20 })).toBe(0);
  });

  const hours = [
    { weekday: 3, open: '09:00', close: '12:30' },
    { weekday: 3, open: '22:00', close: '24:00' },
    { weekday: 4, open: '10:00', close: '11:00' },
  ];

  it('lists the start times of a day every duration within the opening ranges (ADR-0015)', () => {
    expect(daySlots(hours, 3, 60)).toEqual([
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
      { start: '11:00', end: '12:00' },
      { start: '22:00', end: '23:00' },
      { start: '23:00', end: '24:00' },
    ]);
    expect(daySlots(hours, 4, 90)).toEqual([]);
    expect(daySlots(hours, 1, 60)).toEqual([]);
    expect(daySlots(hours, 3, 0)).toEqual([]);
  });

  it('finds the slot of a start time, and only on the grid', () => {
    expect(slotAt(hours, 3, 60, '10:00')).toEqual({ start: '10:00', end: '11:00' });
    expect(slotAt(hours, 3, 60, '23:00')).toEqual({ start: '23:00', end: '24:00' });
    expect(slotAt(hours, 3, 60, '09:30')).toBeNull();
    expect(slotAt(hours, 3, 60, '12:00')).toBeNull();
    expect(slotAt(hours, 4, 60, '10:00')).toEqual({ start: '10:00', end: '11:00' });
  });
});
