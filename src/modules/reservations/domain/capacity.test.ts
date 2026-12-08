import { describe, expect, it } from 'vitest';
import { peakQuantity } from './capacity';

describe('peakQuantity', () => {
  it('sums overlapping windows and treats touching windows as not overlapping', () => {
    const windows = [
      { start: 0, end: 10, quantity: 2 },
      { start: 5, end: 15, quantity: 3 },
      { start: 10, end: 20, quantity: 4 },
    ];
    expect(peakQuantity(windows)).toBe(7); // [10,15): 3 + 4
    expect(peakQuantity(windows, 0, 10)).toBe(5);
    expect(
      peakQuantity([
        { start: 0, end: 5, quantity: 1 },
        { start: 5, end: 9, quantity: 1 },
      ]),
    ).toBe(1);
  });

  it('ignores windows outside the range', () => {
    expect(peakQuantity([{ start: 0, end: 5, quantity: 9 }], 5, 10)).toBe(0);
    expect(peakQuantity([])).toBe(0);
  });
});
