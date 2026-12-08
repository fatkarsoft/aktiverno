import { describe, expect, it } from 'vitest';
import { addMoney, currency, money, multiplyMoney, sumMoney, toMoneyJson } from './money';

describe('money', () => {
  it('stores integer minor units with an ISO currency', () => {
    expect(money(150000, 'TRY')).toEqual({ amountMinor: 150000n, currency: 'TRY' });
  });

  it('rejects non-integer amounts and invalid currencies', () => {
    expect(() => money(10.5, 'TRY')).toThrow(RangeError);
    expect(() => currency('try')).toThrow(RangeError);
    expect(() => currency('EURO')).toThrow(RangeError);
  });

  it('adds, multiplies and sums in the same currency', () => {
    const adult = money(2500, 'EUR');
    expect(addMoney(adult, money(500, 'EUR')).amountMinor).toBe(3000n);
    expect(multiplyMoney(adult, 3).amountMinor).toBe(7500n);
    expect(sumMoney([adult, adult], 'EUR').amountMinor).toBe(5000n);
    expect(sumMoney([], 'EUR').amountMinor).toBe(0n);
  });

  it('refuses to mix currencies', () => {
    expect(() => addMoney(money(1, 'EUR'), money(1, 'USD'))).toThrow(/Currency mismatch/);
  });

  it('serializes safe amounts and rejects unsafe ones', () => {
    expect(toMoneyJson(money(42, 'USD'))).toEqual({ amountMinor: 42, currency: 'USD' });
    expect(() => toMoneyJson(money(2n ** 60n, 'USD'))).toThrow(RangeError);
  });
});
