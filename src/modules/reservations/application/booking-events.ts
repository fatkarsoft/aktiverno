import type { TransactionClient } from '@/infrastructure/database/client';
import { enqueueEvent } from '@/infrastructure/outbox/outbox';
import type { OrganizationContext } from '@/modules/organizations';

/**
 * Outbox events of booking actions (S9, ADR-0005/0010), written in the booking's transaction:
 * - `booking.realtime` for every action: the worker tells connected screens to refetch.
 * - `booking.notify` for actions the other party of an agency booking must hear about: the worker emails them.
 * Payloads carry IDs only; handlers re-read the current state.
 */
export const REALTIME_EVENT = 'booking.realtime';
export const NOTIFY_EVENT = 'booking.notify';

/** Actions that change held capacity (availability screens refetch). */
export const CAPACITY_ACTIONS = new Set([
  'booking.created',
  'booking.cancelled',
  'booking.rejected',
  'booking.expired',
  'booking.modified',
  'booking.no_show',
  'booking.change_requested',
  'booking.change_approved',
  'booking.change_rejected',
  'booking.change_withdrawn',
  'booking.change_expired',
]);

/** Agency actions the provider's decision makers hear about. */
export const TO_PROVIDER = new Set(['booking.created', 'booking.change_requested', 'booking.cancelled']);
/** Provider (or system) actions the agency hears about. */
export const TO_AGENCY = new Set([
  'booking.confirmed',
  'booking.rejected',
  'booking.expired',
  'booking.cancelled',
  'booking.modified',
  'booking.price_changed',
  'booking.change_approved',
  'booking.change_rejected',
  'booking.change_expired',
]);

export async function enqueueBookingEvents(
  tx: TransactionClient,
  by: OrganizationContext | 'SYSTEM',
  booking: { organizationId: string; agencyOrganizationId: string | null },
  action: string,
  bookingId: string,
  changes: Record<string, unknown>,
) {
  const actorKind = by === 'SYSTEM' ? 'SYSTEM' : by.organization.kind;
  const aggregate = { type: 'booking', id: bookingId };
  await enqueueEvent(tx, {
    type: REALTIME_EVENT,
    organizationId: booking.organizationId,
    aggregate,
    payload: { bookingId, action },
  });
  if (!booking.agencyOrganizationId) return; // direct bookings have nobody else to tell
  const toProvider = actorKind === 'AGENCY' && TO_PROVIDER.has(action);
  const toAgency = actorKind !== 'AGENCY' && TO_AGENCY.has(action);
  if (!toProvider && !toAgency) return;
  // Snapshot of what the email describes, as of this action (a later change must not rewrite an earlier message).
  const row = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  const changeId = typeof changes.changeId === 'string' ? changes.changeId : null;
  const change = changeId ? await tx.bookingChange.findUnique({ where: { id: changeId } }) : null;
  await enqueueEvent(tx, {
    type: NOTIFY_EVENT,
    organizationId: booking.organizationId,
    aggregate,
    payload: {
      bookingId,
      action,
      audience: toProvider ? 'PROVIDER' : 'AGENCY',
      actorUserId: by === 'SYSTEM' ? null : by.user.id,
      changeId,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      units: row.units,
      participants: row.participants,
      totalMinor: row.totalMinor,
      holdExpiresAt: row.holdExpiresAt?.toISOString() ?? null,
      reason: action === 'booking.change_rejected' ? (change?.decisionReason ?? null) : row.cancelReason,
      changeStartsAt: change?.startsAt.toISOString() ?? null,
      changeEndsAt: change?.endsAt.toISOString() ?? null,
      changeUnits: change?.units ?? null,
      changeParticipants: change?.participants ?? null,
      changeTotalMinor: change?.listTotalMinor ?? null,
      changeHoldExpiresAt: change?.holdExpiresAt.toISOString() ?? null,
    },
  });
}
