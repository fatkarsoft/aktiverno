import { describe, expect, it } from 'vitest';
import {
  openingHoursValid,
  participantLimitsValid,
  readinessIssues,
  requirementModesValid,
  type ActivityFacts,
} from './activity';

const base: ActivityFacts = {
  name: 'ATV Turu',
  bookingMode: 'SESSION',
  bookingUnit: 'PARTICIPANT',
  durationMinutes: 60,
  rentalMinMinutes: null,
  rentalMaxMinutes: null,
  rentalStepMinutes: null,
  openingHours: null,
  sessionCapacity: null,
  categoryWeights: [1, 0],
  requirementModes: ['PER_GROUP'],
};

describe('readinessIssues', () => {
  it('accepts a complete session activity by participants', () => {
    expect(readinessIssues(base)).toEqual([]);
    expect(readinessIssues({ ...base, requirementModes: [], sessionCapacity: 30 })).toEqual([]);
  });

  it('lists what is missing', () => {
    expect(
      readinessIssues({
        ...base,
        name: ' ',
        durationMinutes: null,
        categoryWeights: [0],
        requirementModes: [],
      }),
    ).toEqual(['NAME_MISSING', 'DURATION_MISSING', 'CATEGORIES_MISSING', 'CAPACITY_LIMIT_MISSING']);
  });

  it('requires rental rules and opening hours for rentals, and a unit pool for resource bookings', () => {
    const rental: ActivityFacts = {
      ...base,
      bookingMode: 'RENTAL',
      bookingUnit: 'RESOURCE',
      durationMinutes: null,
      categoryWeights: [],
      requirementModes: [],
    };
    expect(readinessIssues(rental)).toEqual(['RENTAL_RULES_MISSING', 'OPENING_HOURS_MISSING', 'UNIT_POOL_MISSING']);
    const ready = {
      ...rental,
      rentalMinMinutes: 60,
      rentalMaxMinutes: 240,
      rentalStepMinutes: 15,
      openingHours: [{ weekday: 1, open: '09:00', close: '18:00' }],
      requirementModes: ['PER_UNIT' as const],
    };
    expect(readinessIssues(ready)).toEqual([]);
    expect(readinessIssues({ ...ready, rentalMinMinutes: 300 })).toEqual(['RENTAL_RANGE_INVALID']);
    // a rental by participants needs a resource requirement; a session cap does not apply to rentals
    expect(
      readinessIssues({
        ...ready,
        bookingUnit: 'PARTICIPANT',
        categoryWeights: [1],
        requirementModes: [],
        sessionCapacity: 10,
      }),
    ).toEqual(['CAPACITY_LIMIT_MISSING']);
  });
});

describe('requirementModesValid', () => {
  it('allows one PER_UNIT (+ PER_BOOKING) for resource bookings and no PER_UNIT for participant bookings', () => {
    expect(requirementModesValid('RESOURCE', ['PER_UNIT', 'PER_BOOKING'])).toBe(true);
    expect(requirementModesValid('RESOURCE', ['PER_UNIT', 'PER_UNIT'])).toBe(false);
    expect(requirementModesValid('RESOURCE', ['PER_PARTICIPANT'])).toBe(false);
    expect(requirementModesValid('PARTICIPANT', ['PER_PARTICIPANT', 'PER_GROUP', 'PER_BOOKING'])).toBe(true);
    expect(requirementModesValid('PARTICIPANT', ['PER_UNIT'])).toBe(false);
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

describe('participantLimitsValid', () => {
  it('allows unset limits and min ≤ max only', () => {
    expect(participantLimitsValid(null, null)).toBe(true);
    expect(participantLimitsValid(2, null)).toBe(true);
    expect(participantLimitsValid(null, 2)).toBe(true);
    expect(participantLimitsValid(2, 2)).toBe(true);
    expect(participantLimitsValid(3, 2)).toBe(false);
  });
});
