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
