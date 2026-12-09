import { describe, expect, it } from 'vitest';
import {
  agencyMayCancel,
  bookingNumberOf,
  enteredPrice,
  holdExpiry,
  participantsOf,
  participantsWithinLimits,
  seatsOf,
  unitsNeeded,
} from './booking';

describe('booking rules', () => {
  const lines = [
    { quantity: 2, capacityWeight: 1 }, // adults
    { quantity: 1, capacityWeight: 1 }, // child
    { quantity: 1, capacityWeight: 0 }, // infant on a lap
  ];

  it('counts seats and participants', () => {
    expect(seatsOf(lines)).toBe(3);
    expect(participantsOf(lines)).toBe(4);
  });

  it('computes the units each requirement needs', () => {
    const booked = { seats: 5, units: 3 };
    expect(unitsNeeded({ mode: 'PER_PARTICIPANT', quantity: 1, groupSize: null }, booked)).toBe(5);
    expect(unitsNeeded({ mode: 'PER_GROUP', quantity: 1, groupSize: 4 }, booked)).toBe(2);
    expect(unitsNeeded({ mode: 'PER_GROUP', quantity: 1, groupSize: 4 }, { seats: 0, units: 0 })).toBe(0);
    expect(unitsNeeded({ mode: 'PER_BOOKING', quantity: 1, groupSize: null }, booked)).toBe(1);
    expect(unitsNeeded({ mode: 'PER_UNIT', quantity: 2, groupSize: null }, booked)).toBe(6);
  });

  it('checks participant limits', () => {
    expect(participantsWithinLimits(0, null, null)).toBe(false);
    expect(participantsWithinLimits(2, 2, 6)).toBe(true);
    expect(participantsWithinLimits(1, 2, null)).toBe(false);
    expect(participantsWithinLimits(7, null, 6)).toBe(false);
  });

  it('reads typed booking numbers', () => {
    expect(bookingNumberOf('1042')).toBe(1042);
    expect(bookingNumberOf(' #1042 ')).toBe(1042);
    expect(bookingNumberOf('Ayşe')).toBeNull();
    expect(bookingNumberOf('10-42')).toBeNull();
    expect(bookingNumberOf('1234567890')).toBeNull();
  });
});

describe('agency holds and cancellation (S7)', () => {
  const H = 3_600_000;
  it('holds for 24 h unless the cut-off comes first', () => {
    expect(holdExpiry(0, 100 * H, 60)).toBe(24 * H);
    expect(holdExpiry(0, 10 * H, 60)).toBe(9 * H);
  });
  it('lets agencies cancel pending requests until the start and confirmed ones until the cancellation cut-off', () => {
    expect(agencyMayCancel('PENDING', 9 * H, 10 * H, 24 * 60)).toBe(true);
    expect(agencyMayCancel('PENDING', 10 * H, 10 * H, 0)).toBe(false);
    expect(agencyMayCancel('CONFIRMED', 0, 48 * H, 24 * 60)).toBe(true);
    expect(agencyMayCancel('CONFIRMED', 25 * H, 48 * H, 24 * 60)).toBe(false);
  });
});

describe('enteredPrice (ADR-0014)', () => {
  it('multiplies a unit price by the count, or keeps an entered total', () => {
    expect(enteredPrice({ unitPriceMinor: 150_000 }, 3)).toEqual({ unitPriceMinor: 150_000, totalMinor: 450_000 });
    // a typed total wins and stays fixed: no price per unit is kept to recompute it later
    expect(enteredPrice({ unitPriceMinor: 150_000, totalMinor: 400_000 }, 3)).toEqual({
      unitPriceMinor: null,
      totalMinor: 400_000,
    });
    expect(enteredPrice({ totalMinor: 0 }, 3)).toEqual({ unitPriceMinor: null, totalMinor: 0 });
    expect(enteredPrice({}, 3)).toBeNull();
    expect(enteredPrice({ unitPriceMinor: null, totalMinor: null }, 3)).toBeNull();
  });
});
