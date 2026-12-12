import type { Booking, Membership } from './types';

const at = (wall: string) => Date.parse(wall + '+03:00');

/**
 * What the signed-in member may do with a booking on its detail screen, as on the web's booking page
 * (src/features/bookings/booking-detail.tsx). The API rechecks every rule under lock.
 * - edit: pending or confirmed bookings that have not started (`booking:update`); an agency's change of time or vehicles
 *   on a confirmed booking becomes a change request.
 * - cancel: until the end; agencies cancel their own requests and bookings, providers confirmed bookings (pending
 *   requests are rejected instead, under Approvals).
 * - withdraw: an agency takes back its open change request.
 * - decide: a provider has an agency request or change request to approve or reject.
 */
export function bookingActions(
  kind: Membership['kind'] | undefined,
  permissions: readonly string[],
  booking: Pick<Booking, 'status' | 'start' | 'end' | 'pendingChange' | 'agencyId'>,
  now: number,
) {
  const agency = kind === 'AGENCY';
  const canUpdate = permissions.includes('booking:update');
  const canCancel = permissions.includes('booking:cancel');
  const open = booking.status === 'PENDING' || booking.status === 'CONFIRMED';
  return {
    edit: canUpdate && open && at(booking.start) > now,
    cancel: canCancel && open && at(booking.end) > now && (agency || booking.status === 'CONFIRMED'),
    withdraw: agency && canUpdate && booking.pendingChange !== null,
    decide:
      kind === 'PROVIDER' &&
      (canUpdate || canCancel) &&
      booking.agencyId !== null &&
      (booking.status === 'PENDING' || booking.pendingChange !== null),
  };
}
