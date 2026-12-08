import { describe, expect, it } from 'vitest';
import { missingDefaults, priceIssues, resolvePrice, type PriceRow } from './pricing';

const row = (
  categoryCode: string | null,
  amountMinor: number,
  validFrom: string | null = null,
  validTo: string | null = null,
): PriceRow => ({
  categoryCode,
  validFrom,
  validTo,
  amountMinor,
});

describe('pricing', () => {
  const table = [
    row('ADULT', 250_000),
    row('CHILD', 125_000),
    row('ADULT', 300_000, '2027-06-01', '2027-08-31'), // summer
  ];

  it('accepts a valid table and an empty one', () => {
    expect(priceIssues(table, 'PARTICIPANT', ['ADULT', 'CHILD', 'INFANT'])).toEqual([]);
    expect(priceIssues([], 'PARTICIPANT', ['ADULT'])).toEqual([]);
    expect(priceIssues([row(null, 90_000), row(null, 120_000, '2027-07-01', '2027-07-31')], 'RESOURCE', [])).toEqual(
      [],
    );
  });

  it('reports what is wrong, by row', () => {
    expect(
      priceIssues(
        [
          row(null, 1), // 0: category required
          row('GHOST', 1), // 1: unknown
          row('ADULT', 1),
          row('ADULT', 2), // 3: duplicate default
          row('ADULT', 3, '2027-06-01', null), // 4: incomplete
          row('ADULT', 4, '2027-06-10', '2027-06-01'), // 5: reversed
          row('ADULT', 5, '2027-06-01', '2027-06-30'),
          row('ADULT', 6, '2027-06-30', '2027-07-15'), // 7: overlaps 6 (inclusive days)
          row('CHILD', 7, '2027-06-01', '2027-06-30'), // 8: no default for CHILD
        ],
        'PARTICIPANT',
        ['ADULT', 'CHILD'],
      ),
    ).toEqual([
      { index: 0, field: 'categoryCode', code: 'CATEGORY_REQUIRED' },
      { index: 1, field: 'categoryCode', code: 'UNKNOWN_CATEGORY' },
      { index: 3, field: 'categoryCode', code: 'DUPLICATE_DEFAULT' },
      { index: 4, field: 'validTo', code: 'PERIOD_INCOMPLETE' },
      { index: 5, field: 'validTo', code: 'PERIOD_REVERSED' },
      { index: 7, field: 'validFrom', code: 'PERIOD_OVERLAP' },
      { index: 8, field: 'categoryCode', code: 'DEFAULT_MISSING' },
    ]);
    expect(priceIssues([row('ADULT', 1)], 'RESOURCE', [])).toEqual([
      { index: 0, field: 'categoryCode', code: 'CATEGORY_NOT_ALLOWED' },
    ]);
  });

  it('resolves the price of a day: season first, then the default', () => {
    expect(resolvePrice(table, 'ADULT', '2027-05-31')).toBe(250_000);
    expect(resolvePrice(table, 'ADULT', '2027-06-01')).toBe(300_000);
    expect(resolvePrice(table, 'ADULT', '2027-08-31')).toBe(300_000);
    expect(resolvePrice(table, 'CHILD', '2027-07-01')).toBe(125_000);
    expect(resolvePrice(table, 'INFANT', '2027-07-01')).toBeNull();
  });

  it('lists categories without a default price', () => {
    expect(missingDefaults(table, 'PARTICIPANT', ['ADULT', 'CHILD', 'INFANT'])).toEqual(['INFANT']);
    expect(missingDefaults([], 'RESOURCE', [])).toEqual([null]);
  });
});
