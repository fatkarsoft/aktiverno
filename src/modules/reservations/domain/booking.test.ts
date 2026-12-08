import { describe, expect, it } from 'vitest';
import { bookingReference, participantsOf, participantsWithinLimits, seatsOf, unitsNeeded } from './booking';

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

  it('makes readable references', () => {
    const reference = bookingReference((n) => Uint8Array.from({ length: n }, (_, i) => i * 7));
    expect(reference).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });
});
