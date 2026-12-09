import type { RequirementMode } from '@/modules/catalog/contracts/views';

/**
 * Booking rules (FR-BKG, BR-CAP-01…03, ADR-0011). Framework-independent.
 * - `seats` = Σ quantity × capacity weight of participant categories (infants with weight 0 take no seat).
 * - Units needed per required pool (DATABASE_DESIGN.md `activity_resource_requirement`):
 *   PER_PARTICIPANT: seats × quantity; PER_GROUP: ⌈seats / group size⌉ × quantity; PER_BOOKING: quantity;
 *   PER_UNIT: booked units × quantity (activities booked by resource count).
 */
export type Line = { quantity: number; capacityWeight: number };

export const seatsOf = (lines: readonly Line[]) => lines.reduce((sum, l) => sum + l.quantity * l.capacityWeight, 0);
export const participantsOf = (lines: readonly Line[]) => lines.reduce((sum, l) => sum + l.quantity, 0);

export function unitsNeeded(
  requirement: { mode: RequirementMode; quantity: number; groupSize: number | null },
  booked: { seats: number; units: number },
): number {
  switch (requirement.mode) {
    case 'PER_PARTICIPANT':
      return booked.seats * requirement.quantity;
    case 'PER_GROUP':
      return booked.seats === 0 ? 0 : Math.ceil(booked.seats / (requirement.groupSize ?? 1)) * requirement.quantity;
    case 'PER_BOOKING':
      return requirement.quantity;
    case 'PER_UNIT':
      return booked.units * requirement.quantity;
  }
}

/** Participant count within the activity's per-booking limits (either may be unset). */
export const participantsWithinLimits = (count: number, min: number | null, max: number | null) =>
  count >= 1 && (min === null || count >= min) && (max === null || count <= max);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: read out over the phone

/** Human-friendly booking reference, e.g. `RZ7K-4M2Q`. `random` yields bytes (crypto in production). */
export function bookingReference(random: (n: number) => Uint8Array): string {
  const chars = [...random(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Agency bookings hold capacity while they wait for the provider (BR-BKG-03, owner decision 2026-12-08). */
export const HOLD_HOURS = 24;

/**
 * Deadline of a pending booking: 24 h after it was made, or the booking cut-off before the start, whichever is earlier
 * (BR-BKG-03). Bookings are only accepted before the cut-off, so the deadline is always after `now`.
 */
export function holdExpiry(now: number, startsAt: number, cutoffMinutes: number, holdHours = HOLD_HOURS): number {
  return Math.min(now + holdHours * 3_600_000, startsAt - cutoffMinutes * 60_000);
}

/**
 * Whether an agency may still cancel its own booking (BR-BKG-08, Q-05): a pending request until the start, a confirmed
 * booking until the activity's cancellation cut-off before the start. Later, only the provider may cancel.
 */
export function agencyMayCancel(
  status: 'PENDING' | 'CONFIRMED',
  now: number,
  startsAt: number,
  cancellationCutoffMinutes: number,
): boolean {
  if (status === 'PENDING') return now < startsAt;
  return now <= startsAt - cancellationCutoffMinutes * 60_000;
}

/**
 * The price a provider enters for a booking (ADR-0014, owner decision 2026-12-09): a price per resource (bookings by
 * resource count, e.g. per ATV) or per person, or a total. A typed total wins and is kept as it is (no price per unit
 * is stored then, so later count changes never recompute it); otherwise total = unit price × count. Null when neither
 * was entered.
 */
export function enteredPrice(
  input: { unitPriceMinor?: number | null; totalMinor?: number | null },
  count: number,
): { unitPriceMinor: number | null; totalMinor: number } | null {
  const unit = input.unitPriceMinor ?? null;
  const total = input.totalMinor ?? null;
  if (total !== null) return { unitPriceMinor: null, totalMinor: total };
  if (unit !== null) return { unitPriceMinor: unit, totalMinor: unit * count };
  return null;
}
