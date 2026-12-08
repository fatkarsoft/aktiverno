import { describe, expect, it } from 'vitest';
import { addDays, isDate, isoWeekday, isTime, normalizeRule, occurrences } from './schedule';

describe('schedule rules', () => {
  it('validates dates and times', () => {
    expect(isDate('2026-12-31')).toBe(true);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-1-01')).toBe(false);
    expect(isTime('07:30')).toBe(true);
    expect(isTime('24:00')).toBe(false);
    expect(isTime('7:30')).toBe(false);
  });

  it('computes days and ISO weekdays across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(isoWeekday('2026-12-07')).toBe(1); // Monday
    expect(isoWeekday('2026-12-13')).toBe(7); // Sunday
  });

  it('normalizes weekdays and start times', () => {
    expect(
      normalizeRule({
        validFrom: '2026-01-01',
        validTo: null,
        weekdays: [7, 1, 1],
        startTimes: ['14:00', '09:00', '14:00'],
      }),
    ).toEqual({ validFrom: '2026-01-01', validTo: null, weekdays: [1, 7], startTimes: ['09:00', '14:00'] });
  });

  it('lists occurrences on the chosen weekdays within the validity period', () => {
    const rule = { validFrom: '2026-12-09', validTo: '2026-12-14', weekdays: [1, 3], startTimes: ['17:00', '07:00'] };
    expect(occurrences(rule, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-09T07:00', // Wednesday
      '2026-12-09T17:00',
      '2026-12-14T07:00', // Monday (last valid day)
      '2026-12-14T17:00',
    ]);
    expect(occurrences(rule, '2026-12-10', '2026-12-13')).toEqual([]);
    expect(occurrences({ ...rule, validTo: null }, '2026-12-20', '2026-12-21')).toEqual([
      '2026-12-21T07:00',
      '2026-12-21T17:00',
    ]);
  });
});
