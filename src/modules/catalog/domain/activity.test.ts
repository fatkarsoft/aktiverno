import { describe, expect, it } from 'vitest';
import { openingHoursValid, readinessIssues, type ActivityFacts } from './activity';

const base: ActivityFacts = {
  name: 'ATV Turu',
  durationMinutes: 60,
  openingHours: [{ weekday: 1, open: '09:00', close: '18:00' }],
  hasPool: true,
};

describe('readinessIssues', () => {
  it('accepts a named activity with opening hours and a pool', () => {
    expect(readinessIssues(base)).toEqual([]);
  });

  it('lists what is missing', () => {
    expect(readinessIssues({ ...base, name: ' ', openingHours: [], hasPool: false })).toEqual([
      'NAME_MISSING',
      'OPENING_HOURS_MISSING',
      'POOL_MISSING',
    ]);
  });
});

describe('openingHoursValid', () => {
  it('checks weekdays, times and overlaps', () => {
    expect(
      openingHoursValid([
        { weekday: 1, open: '09:00', close: '12:00' },
        { weekday: 1, open: '13:00', close: '24:00' },
      ]),
    ).toBe(true);
    expect(openingHoursValid([{ weekday: 8, open: '09:00', close: '12:00' }])).toBe(false);
    expect(openingHoursValid([{ weekday: 1, open: '12:00', close: '09:00' }])).toBe(false);
    expect(
      openingHoursValid([
        { weekday: 2, open: '09:00', close: '12:00' },
        { weekday: 2, open: '11:00', close: '13:00' },
      ]),
    ).toBe(false);
    expect(openingHoursValid([{ weekday: 3, open: '9:00', close: '12:00' }])).toBe(false);
  });
});
