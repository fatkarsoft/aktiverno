/**
 * Session schedules (FR-SCH-01/02). Framework-independent: calendar dates (`YYYY-MM-DD`) and wall times (`HH:mm`) in the
 * organization's time zone; converting to UTC instants is the caller's job (DST policy in `src/shared/zoned-time.ts`).
 */
export type ScheduleRule = {
  validFrom: string;
  validTo: string | null;
  /** ISO weekdays 1 (Monday) … 7 (Sunday). */
  weekdays: number[];
  /** `HH:mm`. */
  startTimes: string[];
};

/** How far ahead sessions exist and can be booked (owner decision 2026-12-08: 3 months). */
export const SESSION_HORIZON_DAYS = 90;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A real calendar date `YYYY-MM-DD`. */
export function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const isTime = (value: string) => TIME.test(value);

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

/** Normalize a rule: unique sorted weekdays and start times. */
export function normalizeRule(rule: ScheduleRule): ScheduleRule {
  return {
    ...rule,
    weekdays: [...new Set(rule.weekdays)].sort((a, b) => a - b),
    startTimes: [...new Set(rule.startTimes)].sort(),
  };
}

/**
 * The wall-clock starts (`YYYY-MM-DDTHH:mm`) a rule produces between `from` and `to` (inclusive calendar dates),
 * clipped to the rule's validity period. Ordered by time.
 */
export function occurrences(rule: ScheduleRule, from: string, to: string): string[] {
  const start = rule.validFrom > from ? rule.validFrom : from;
  const end = rule.validTo !== null && rule.validTo < to ? rule.validTo : to;
  const result: string[] = [];
  const weekdays = new Set(rule.weekdays);
  const times = [...rule.startTimes].sort();
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (!weekdays.has(isoWeekday(date))) continue;
    for (const time of times) result.push(`${date}T${time}`);
  }
  return result;
}
