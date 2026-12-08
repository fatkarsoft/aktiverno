import type { BookingUnit } from './activity';

/**
 * Base prices of an activity (FR-PRC-01/02, BR-PRC-01). Framework-independent. One default price per participant
 * category (activities booked by people) or a single per-resource price (`categoryCode` null, activities booked by
 * resource count); optional dated prices (seasons) override the default on the calendar days they cover (inclusive).
 */
export type PriceRow = {
  categoryCode: string | null;
  validFrom: string | null;
  validTo: string | null;
  amountMinor: number;
};

export type PriceIssue = {
  index: number;
  field: 'categoryCode' | 'validFrom' | 'validTo';
  code:
    | 'CATEGORY_REQUIRED'
    | 'CATEGORY_NOT_ALLOWED'
    | 'UNKNOWN_CATEGORY'
    | 'PERIOD_INCOMPLETE'
    | 'PERIOD_REVERSED'
    | 'DUPLICATE_DEFAULT'
    | 'PERIOD_OVERLAP'
    | 'DEFAULT_MISSING';
};

const key = (row: PriceRow) => row.categoryCode ?? '';

/** Problems of a complete price table for an activity; empty = valid. An empty table is valid (no prices yet). */
export function priceIssues(
  rows: readonly PriceRow[],
  unit: BookingUnit,
  categoryCodes: readonly string[],
): PriceIssue[] {
  const issues: PriceIssue[] = [];
  const codes = new Set(categoryCodes);
  const defaults = new Set<string>();
  rows.forEach((row, index) => {
    if (unit === 'PARTICIPANT' && row.categoryCode === null)
      issues.push({ index, field: 'categoryCode', code: 'CATEGORY_REQUIRED' });
    if (unit === 'RESOURCE' && row.categoryCode !== null)
      issues.push({ index, field: 'categoryCode', code: 'CATEGORY_NOT_ALLOWED' });
    if (unit === 'PARTICIPANT' && row.categoryCode !== null && !codes.has(row.categoryCode))
      issues.push({ index, field: 'categoryCode', code: 'UNKNOWN_CATEGORY' });
    if ((row.validFrom === null) !== (row.validTo === null))
      issues.push({ index, field: row.validFrom === null ? 'validFrom' : 'validTo', code: 'PERIOD_INCOMPLETE' });
    else if (row.validFrom !== null && row.validTo !== null && row.validTo < row.validFrom)
      issues.push({ index, field: 'validTo', code: 'PERIOD_REVERSED' });
    if (row.validFrom === null && row.validTo === null) {
      if (defaults.has(key(row))) issues.push({ index, field: 'categoryCode', code: 'DUPLICATE_DEFAULT' });
      defaults.add(key(row));
    }
  });
  const dated = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.validFrom !== null && row.validTo !== null && row.validFrom <= row.validTo);
  for (let i = 0; i < dated.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = dated[i]!.row;
      const b = dated[j]!.row;
      if (key(a) === key(b) && a.validFrom! <= b.validTo! && b.validFrom! <= a.validTo!) {
        issues.push({ index: dated[i]!.index, field: 'validFrom', code: 'PERIOD_OVERLAP' });
        break;
      }
    }
    if (!defaults.has(key(dated[i]!.row)))
      issues.push({ index: dated[i]!.index, field: 'categoryCode', code: 'DEFAULT_MISSING' });
  }
  return issues;
}

/** The price in effect on a calendar day: a dated price covering it, else the default; null if none. */
export function resolvePrice(rows: readonly PriceRow[], categoryCode: string | null, date: string): number | null {
  const own = rows.filter((row) => row.categoryCode === categoryCode);
  const dated = own.find((row) => row.validFrom !== null && row.validFrom <= date && date <= row.validTo!);
  return (dated ?? own.find((row) => row.validFrom === null))?.amountMinor ?? null;
}

/** Categories (or the per-resource price) that have no default price yet: the activity cannot be priced for them. */
export function missingDefaults(
  rows: readonly PriceRow[],
  unit: BookingUnit,
  categoryCodes: readonly string[],
): (string | null)[] {
  const defaults = new Set(rows.filter((row) => row.validFrom === null).map(key));
  const needed = unit === 'RESOURCE' ? [null] : categoryCodes;
  return needed.filter((code) => !defaults.has(code ?? ''));
}
