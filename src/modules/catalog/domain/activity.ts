/**
 * Activity rules (FR-CAT-02, ADR-0016). Framework-independent: plain data in, readiness issues out. An activity is
 * booked by resource count for a fixed duration at the start times its opening hours give.
 */
export type OpeningHours = { weekday: number; open: string; close: string }[];

/** A booking lasts at most one day: start times are computed within a day's opening ranges. */
export const MAX_DURATION_MINUTES = 1440;

export type ActivityFacts = {
  name: string;
  durationMinutes: number;
  openingHours: OpeningHours;
  /** The pool the activity sells is set and not archived. */
  hasPool: boolean;
};

export type ReadinessIssue = 'NAME_MISSING' | 'OPENING_HOURS_MISSING' | 'POOL_MISSING';

const minutesOf = (hhmm: string) => {
  const [h = '', m = ''] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
};

/** Opening hours are well formed: weekday 1 (Mon)…7 (Sun), `HH:mm`, open before close, no overlaps on one day. */
export function openingHoursValid(hours: OpeningHours): boolean {
  const byDay = new Map<number, [number, number][]>();
  for (const slot of hours) {
    if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7) return false;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.open) || !/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(slot.close))
      return false;
    const range: [number, number] = [minutesOf(slot.open), minutesOf(slot.close)];
    if (range[0] >= range[1]) return false;
    const day = byDay.get(slot.weekday) ?? [];
    if (day.some(([s, e]) => range[0] < e && s < range[1])) return false;
    byDay.set(slot.weekday, [...day, range]);
  }
  return true;
}

/** What is missing before an activity can be activated (sold). Empty = ready. */
export function readinessIssues(a: ActivityFacts): ReadinessIssue[] {
  const issues: ReadinessIssue[] = [];
  if (!a.name.trim()) issues.push('NAME_MISSING');
  if (a.openingHours.length === 0) issues.push('OPENING_HOURS_MISSING');
  if (!a.hasPool) issues.push('POOL_MISSING');
  return issues;
}
