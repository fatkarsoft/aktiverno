import type { BookingUnit, OpeningHours, RequirementMode } from '@/modules/catalog/contracts/views';
import { peakQuantity, type Window } from './capacity';

/**
 * Availability arithmetic (FR-AVL-01, BR-CAP-01…03, ADR-0011). Framework-independent; instants in ms, half-open ranges.
 * What is free is derived from pools: quantity − (unavailable + allocated) at the busiest instant of the occupied range.
 * Allocations by bookings join the windows in S6; the formulas do not change.
 */

/** The range a booking occupies its resources: preparation before the start, buffer after the end. */
export function occupancy(start: number, end: number, preparationMinutes: number, bufferMinutes: number) {
  return { start: start - preparationMinutes * 60_000, end: end + bufferMinutes * 60_000 };
}

/** Units of a pool free during the whole range. */
export function freeUnits(quantity: number, busy: readonly Window[], range: { start: number; end: number }): number {
  return Math.max(0, quantity - peakQuantity(busy, range.start, range.end));
}

export type RequirementFree = { mode: RequirementMode; quantity: number; groupSize: number | null; free: number };

/**
 * How much can still be sold given the free units of each required pool: participants (seats) for activities booked
 * by people, resources (e.g. ATVs) for activities booked by resource count. Null = no resource limits it.
 * A PER_BOOKING requirement that cannot be met makes the answer 0.
 */
export function sellableFromResources(unit: BookingUnit, requirements: readonly RequirementFree[]): number | null {
  let limit = Infinity;
  for (const r of requirements) {
    const units = Math.floor(r.free / r.quantity);
    if (r.mode === 'PER_BOOKING') {
      if (units < 1) return 0;
      continue;
    }
    if (unit === 'RESOURCE' ? r.mode === 'PER_UNIT' : r.mode === 'PER_PARTICIPANT') limit = Math.min(limit, units);
    else if (unit === 'PARTICIPANT' && r.mode === 'PER_GROUP') limit = Math.min(limit, units * (r.groupSize ?? 1));
  }
  return limit === Infinity ? null : limit;
}

/** Remaining capacity of a session: the session cap minus booked seats, and what the resources allow. */
export function sessionRemaining(cap: number | null, bookedSeats: number, fromResources: number | null): number | null {
  const byCap = cap === null ? null : Math.max(0, cap - bookedSeats);
  if (byCap === null) return fromResources;
  if (fromResources === null) return byCap;
  return Math.min(byCap, fromResources);
}

export type RentalRules = {
  minMinutes: number | null;
  maxMinutes: number | null;
  stepMinutes: number | null;
  openingHours: OpeningHours | null;
};

export type RentalIssue =
  'RENTAL_RULES_MISSING' | 'DURATION_TOO_SHORT' | 'DURATION_TOO_LONG' | 'OUTSIDE_OPENING_HOURS' | 'START_NOT_ON_STEP';

const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Check a requested rental against the activity's rules. `start`/`end` are wall times `YYYY-MM-DDTHH:mm` on the same
 * day (rentals do not cross midnight); `weekday` is the ISO weekday of that day. Starts are allowed every `step`
 * minutes from the opening time of the range that contains the rental.
 */
export function rentalIssues(rules: RentalRules, start: string, end: string, weekday: number): RentalIssue[] {
  if (!rules.minMinutes || !rules.maxMinutes || !rules.stepMinutes || !rules.openingHours)
    return ['RENTAL_RULES_MISSING'];
  const issues: RentalIssue[] = [];
  const from = minutesOf(start.slice(11));
  const sameDay = start.slice(0, 10) === end.slice(0, 10);
  // Ending at 00:00 of the following day counts as 24:00 of the start day (opening ranges may close at 24:00); any other
  // end on another day is a multi-day range, which rentals do not allow.
  const untilMidnight = !sameDay && end.slice(11) === '00:00' && end.slice(0, 10) === nextDay(start.slice(0, 10));
  const to = sameDay ? minutesOf(end.slice(11)) : untilMidnight ? 24 * 60 : Infinity;
  const duration = to - from;
  if (duration < rules.minMinutes) issues.push('DURATION_TOO_SHORT');
  if (duration > rules.maxMinutes) issues.push('DURATION_TOO_LONG');
  const range = rules.openingHours.find(
    (h) => h.weekday === weekday && minutesOf(h.open) <= from && to <= minutesOf(h.close),
  );
  if (!range) issues.push('OUTSIDE_OPENING_HOURS');
  else if ((from - minutesOf(range.open)) % rules.stepMinutes !== 0) issues.push('START_NOT_ON_STEP');
  return issues;
}

/**
 * Start times of a day for an activity with a fixed duration (ADR-0015): within each opening range of that weekday,
 * every `durationMinutes` from the opening time, as long as the booking ends by the closing time. Returns wall times
 * `HH:mm`; an end at midnight is `24:00`.
 */
export function daySlots(
  openingHours: OpeningHours | null,
  weekday: number,
  durationMinutes: number | null,
): { start: string; end: string }[] {
  if (!openingHours || !durationMinutes || durationMinutes <= 0) return [];
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return openingHours
    .filter((h) => h.weekday === weekday)
    .sort((a, b) => a.open.localeCompare(b.open))
    .flatMap((h) => {
      const slots: { start: string; end: string }[] = [];
      const close = minutesOf(h.close);
      for (let from = minutesOf(h.open); from + durationMinutes <= close; from += durationMinutes) {
        slots.push({ start: hhmm(from), end: hhmm(from + durationMinutes) });
      }
      return slots;
    });
}
