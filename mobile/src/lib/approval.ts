import { minorInput, priceMinor } from './booking-form';
import type { Booking } from './types';
export type Decision = 'approve' | 'reject';

export function decisionRequest(
  booking: Pick<Booking, 'status' | 'pendingChange' | 'agencyId' | 'version' | 'unitPriceMinor'>,
  decision: Decision,
  value: string,
) {
  const change = booking.status === 'CONFIRMED' && !!booking.pendingChange;
  if (!booking.agencyId || (!change && booking.status !== 'PENDING')) return { error: 'NOT_PENDING' } as const;
  const version = { expectedVersion: booking.version };
  if (decision === 'reject') {
    const reason = value.trim();
    if (reason.length < 2 || reason.length > 500) return { error: 'reason' } as const;
    return { action: change ? 'change/reject' : 'reject', body: { ...version, reason } } as const;
  }
  if (change && booking.unitPriceMinor !== null && !value.trim())
    return { action: 'change/approve', body: version } as const;
  const totalMinor = priceMinor(value);
  if (!Number.isSafeInteger(totalMinor) || totalMinor > 1_000_000_000) return { error: 'price' } as const;
  return { action: change ? 'change/approve' : 'confirm', body: { ...version, totalMinor } } as const;
}

/**
 * The total a change approval without an entered amount keeps (the server's `priceAfter`, booking-lifecycle.ts):
 * a booking priced per person moving to a vehicle count keeps its agreed total; otherwise the saved rate times the
 * requested vehicles (or people). `null` when there is no rate: an amount must be entered.
 */
export function blankApprovalTotal(
  booking: Pick<Booking, 'units' | 'unitPriceMinor' | 'totalMinor' | 'pendingChange'>,
): number | null {
  const change = booking.pendingChange;
  if (!change || booking.unitPriceMinor === null || booking.totalMinor === null) return null;
  if (booking.units === 0 && change.units > 0) return booking.totalMinor;
  return booking.unitPriceMinor * (change.units > 0 ? change.units : change.participants);
}

/**
 * The total to start from when approving a new agency request: the provider's price definition (FR-PRC-05) times the
 * vehicles, as the input reads it. Empty when there is none (or for a change request); the provider can change it.
 */
export function suggestedApprovalInput(
  booking: Pick<Booking, 'status' | 'pendingChange' | 'units' | 'suggestedUnitPriceMinor'>,
): string {
  if (booking.status !== 'PENDING' || booking.pendingChange || booking.suggestedUnitPriceMinor === null) return '';
  if (booking.units <= 0) return '';
  return minorInput(booking.suggestedUnitPriceMinor * booking.units);
}
