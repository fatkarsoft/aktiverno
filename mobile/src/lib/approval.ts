import { priceMinor } from './booking-form';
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
