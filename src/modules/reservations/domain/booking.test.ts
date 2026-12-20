import { describe, expect, it } from 'vitest';
import { agencyMayCancel, bookingNumberOf, enteredPrice, holdExpiry, ridersRange } from './booking';

describe('booking rules', () => {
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

describe('ridersRange (ATV: two riders per vehicle, one vehicle may carry one)', () => {
  it('allows 2N or 2N − 1 people on ATV activities', () => {
    expect(ridersRange('ATV', 1)).toEqual({ min: 1, max: 2 });
    expect(ridersRange(' atv ', 3)).toEqual({ min: 5, max: 6 });
  });
  it('has no rule for other activities or bookings without vehicles', () => {
    expect(ridersRange('Balon', 3)).toBeNull();
    expect(ridersRange('ATV Gece', 3)).toBeNull();
    expect(ridersRange('ATV', 0)).toBeNull();
  });
});
