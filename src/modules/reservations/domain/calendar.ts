/**
 * Calendar helpers. Framework-independent: calendar dates (`YYYY-MM-DD`) in the organization's time zone; converting to
 * UTC instants is the caller's job (DST policy in `src/shared/zoned-time.ts`).
 */

/** How far ahead bookings can be made (owner decision 2026-12-08: 3 months). */
export const BOOKING_HORIZON_DAYS = 90;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date `YYYY-MM-DD`. */
export function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}
