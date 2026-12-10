import type { Booking, Membership } from './types';

/** BookingView.start is an Istanbul wall-clock minute (ADR-0012). The API rechecks the rule under lock. */
export function canRecordOutcome(
  kind: Membership['kind'] | undefined,
  permissions: readonly string[],
  booking: Pick<Booking, 'status' | 'start'>,
  now: number,
) {
  return (
    kind === 'PROVIDER' &&
    permissions.includes('booking:complete') &&
    booking.status === 'CONFIRMED' &&
    Date.parse(booking.start + '+03:00') <= now
  );
}

/** Schedule one render even when the start passed between rendering and installing the effect. */
export function outcomeRefreshDelay(start: string, now: number) {
  const delay = Date.parse(start + '+03:00') - now;
  return Number.isFinite(delay) && delay < 2147483647 ? Math.max(0, Math.ceil(delay)) : null;
}
