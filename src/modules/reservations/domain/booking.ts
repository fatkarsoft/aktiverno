/**
 * Booking rules (FR-BKG, ADR-0014/0016). Framework-independent. A booking takes `units` resources of the activity's pool
 * for its slot; the people count is recorded next to it.
 */

/**
 * A typed booking number (ADR-0015), e.g. `1042` or `#1042`; null when the text is not one. Lookups by number are always
 * scoped to the caller's organization or agency.
 */
export function bookingNumberOf(text: string): number | null {
  const match = /^#?(\d{1,9})$/.exec(text.trim());
  return match ? Number(match[1]) : null;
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

/**
 * People per booking on ATV activities (owner rule 2026-12-20): an ATV takes two riders, and at most one ATV may go
 * with a single rider, so N vehicles carry 2N or 2N − 1 people. Applies to activities whose type is "ATV" (any case);
 * other activities, and bookings without vehicles, have no rule. Returns the allowed range or null.
 */
export function ridersRange(activityType: string, units: number): { min: number; max: number } | null {
  if (units <= 0 || activityType.trim().toLocaleUpperCase('tr-TR') !== 'ATV') return null;
  return { min: units * 2 - 1, max: units * 2 };
}
