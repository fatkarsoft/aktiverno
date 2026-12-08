/**
 * Money as integer minor units + ISO 4217 currency (AGENTS.md §5, BR-PRC-01).
 * Amounts are `bigint` to avoid floating point and overflow; JSON uses `amountMinor` as a number
 * only when it is a safe integer.
 */

export type Currency = string & { readonly __brand: 'Currency' };

export type Money = Readonly<{ amountMinor: bigint; currency: Currency }>;

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function currency(code: string): Currency {
  if (!CURRENCY_PATTERN.test(code)) throw new RangeError(`Invalid ISO 4217 currency code: ${code}`);
  return code as Currency;
}

export function money(amountMinor: bigint | number, currencyCode: string): Money {
  if (typeof amountMinor === 'number' && !Number.isSafeInteger(amountMinor)) {
    throw new RangeError('Money amounts must be integers in minor units.');
  }
  return Object.freeze({ amountMinor: BigInt(amountMinor), currency: currency(currencyCode) });
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) throw new RangeError(`Currency mismatch: ${a.currency} vs ${b.currency}`);
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function multiplyMoney(value: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity)) throw new RangeError('Quantity must be an integer.');
  return money(value.amountMinor * BigInt(quantity), value.currency);
}

export function sumMoney(values: readonly Money[], currencyCode: string): Money {
  return values.reduce((total, value) => addMoney(total, value), money(0n, currencyCode));
}

/** API representation (docs/API_CONTRACT.md §1). Throws if the amount cannot be represented safely in JSON. */
export function toMoneyJson(value: Money): { amountMinor: number; currency: string } {
  const asNumber = Number(value.amountMinor);
  if (!Number.isSafeInteger(asNumber)) throw new RangeError('Amount exceeds the JSON safe integer range.');
  return { amountMinor: asNumber, currency: value.currency };
}
