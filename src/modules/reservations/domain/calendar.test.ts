import { describe, expect, it } from 'vitest';
import { addDays, isDate, isoWeekday } from './calendar';

describe('calendar', () => {
  it('validates dates', () => {
    expect(isDate('2026-12-31')).toBe(true);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-1-01')).toBe(false);
  });

  it('computes days and ISO weekdays across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(isoWeekday('2026-12-07')).toBe(1); // Monday
    expect(isoWeekday('2026-12-13')).toBe(7); // Sunday
  });
});
