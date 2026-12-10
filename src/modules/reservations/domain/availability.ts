import type { OpeningHours } from '@/modules/catalog/contracts/views';
import { peakQuantity, type Window } from './capacity';

/**
 * Availability arithmetic (FR-AVL-01, BR-CAP-01/02, ADR-0016). Framework-independent; instants in ms, half-open ranges.
 * What is free is derived from the pool: quantity − (unavailable + allocated) at the busiest instant of the booking.
 */

/** Units of a pool free during the whole range. */
export function freeUnits(quantity: number, busy: readonly Window[], range: { start: number; end: number }): number {
  return Math.max(0, quantity - peakQuantity(busy, range.start, range.end));
}

/** A hold a booking already has: `quantity` units of a pool over [start, end). */
export type Hold = { poolId: string; start: number; end: number; quantity: number };

/**
 * Units a booking's own holds can lend to a new interval of the same pool (S8): only holds that cover the whole range
 * count, whatever their boundaries (older bookings may hold more than their saved interval).
 */
export function heldOver(holds: readonly Hold[], poolId: string, range: { start: number; end: number }): number {
  return holds
    .filter((h) => h.poolId === poolId && h.start <= range.start && h.end >= range.end)
    .reduce((sum, h) => sum + h.quantity, 0);
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export type DaySlot = { start: string; end: string };

/**
 * Start times of a day (ADR-0015): within each opening range of that weekday, every `durationMinutes` from the opening
 * time, as long as the booking ends by the closing time. Wall times `HH:mm`; an end at midnight is `24:00`.
 */
export function daySlots(openingHours: OpeningHours, weekday: number, durationMinutes: number): DaySlot[] {
  if (durationMinutes <= 0) return [];
  return openingHours
    .filter((h) => h.weekday === weekday)
    .sort((a, b) => a.open.localeCompare(b.open))
    .flatMap((h) => {
      const slots: DaySlot[] = [];
      const close = minutesOf(h.close);
      for (let from = minutesOf(h.open); from + durationMinutes <= close; from += durationMinutes) {
        slots.push({ start: hhmm(from), end: hhmm(from + durationMinutes) });
      }
      return slots;
    });
}

/** The day's slot starting at `time` (`HH:mm`), or null when the activity offers no booking at that time. */
export function slotAt(
  openingHours: OpeningHours,
  weekday: number,
  durationMinutes: number,
  time: string,
): DaySlot | null {
  return daySlots(openingHours, weekday, durationMinutes).find((s) => s.start === time) ?? null;
}
