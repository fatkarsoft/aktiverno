import { serverEnv } from '@/config/env';
import { db } from '@/infrastructure/database/client';
import { mailer } from '@/infrastructure/email/mailer';
import type { OutboxHandler } from '@/infrastructure/outbox/outbox';
import { channels, realtime } from '@/infrastructure/realtime/realtime';
import { activityNames } from '@/modules/catalog';
import { membersWithPermission, organizationNames } from '@/modules/organizations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { bookingEmail, formatWallTime, type BookingEmailData } from './booking-emails';
import { CAPACITY_ACTIONS, NOTIFY_EVENT, REALTIME_EVENT } from './booking-events';

/**
 * Worker handlers of booking events (S9). At-least-once: realtime publishes are deduplicated by Pubb through the
 * idempotency key; an email retry after a partial failure may repeat a message (ADR-0005), which is acceptable.
 */
const str = (payload: unknown, key: string) => {
  const value = (payload as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value : null;
};

const amountOf = (b: { units: number; participants: number }) =>
  b.units > 0 ? `${b.units} adet` : `${b.participants} kişi`;
const range = (start: Date, end: Date) => {
  const s = utcToWallTime(start, TIME_ZONE);
  const e = utcToWallTime(end, TIME_ZONE);
  return `${formatWallTime(s)}–${e.slice(11, 16)}`;
};

const publishBookingChange: OutboxHandler = async (event) => {
  const publisher = realtime();
  if (!publisher.enabled) return;
  const bookingId = str(event.payload, 'bookingId');
  const action = str(event.payload, 'action') ?? '';
  if (!bookingId) return;
  const booking = await db().booking.findUnique({
    where: { id: bookingId },
    select: { organizationId: true, agencyOrganizationId: true, activityId: true },
  });
  if (!booking) return;
  const orgChannels = [
    channels.organization(booking.organizationId),
    ...(booking.agencyOrganizationId ? [channels.organization(booking.agencyOrganizationId)] : []),
  ];
  await publisher.publish(orgChannels, 'booking.changed', { bookingId }, `${event.id}:booking`);
  if (CAPACITY_ACTIONS.has(action)) {
    await publisher.publish(
      [channels.organization(booking.organizationId), channels.availability(booking.organizationId)],
      'availability.changed',
      { activityId: booking.activityId },
      `${event.id}:availability`,
    );
  }
};

const notifyOtherParty: OutboxHandler = async (event) => {
  const bookingId = str(event.payload, 'bookingId');
  const action = str(event.payload, 'action');
  const audience = str(event.payload, 'audience');
  if (!bookingId || !action || (audience !== 'PROVIDER' && audience !== 'AGENCY')) return;
  const booking = await db().booking.findUnique({ where: { id: bookingId } });
  if (!booking?.agencyOrganizationId) return;
  const changeId = str(event.payload, 'changeId');
  const change = changeId ? await db().bookingChange.findUnique({ where: { id: changeId } }) : null;
  const recipientOrg = audience === 'PROVIDER' ? booking.organizationId : booking.agencyOrganizationId;
  const actorUserId = str(event.payload, 'actorUserId');
  const recipients = (await membersWithPermission(recipientOrg, 'booking:update')).filter(
    (r) => r.userId !== actorUserId,
  );
  if (recipients.length === 0) return;
  const [orgNames, activities] = await Promise.all([
    organizationNames([booking.organizationId, booking.agencyOrganizationId]),
    activityNames([booking.activityId]),
  ]);
  const reason =
    action === 'booking.change_rejected' ? (change?.decisionReason ?? null) : (booking.cancelReason ?? null);
  const base: Omit<BookingEmailData, 'to'> = {
    link: `${serverEnv().BETTER_AUTH_URL.replace(/\/$/, '')}/bookings/${booking.id}`,
    reference: booking.reference,
    activityName: activities.get(booking.activityId) ?? 'Aktivite',
    providerName: orgNames.get(booking.organizationId) ?? 'Organizasyon',
    agencyName: orgNames.get(booking.agencyOrganizationId) ?? 'Acente',
    when: range(booking.startsAt, booking.endsAt),
    amount: amountOf(booking),
    totalMinor: booking.totalMinor,
    holdUntil: booking.holdExpiresAt ? formatWallTime(utcToWallTime(booking.holdExpiresAt, TIME_ZONE)) : null,
    reason,
    change: change
      ? {
          when: range(change.startsAt, change.endsAt),
          amount: amountOf(change),
          totalMinor: change.listTotalMinor,
          holdUntil: formatWallTime(utcToWallTime(change.holdExpiresAt, TIME_ZONE)),
        }
      : null,
  };
  for (const recipient of recipients) {
    const message = bookingEmail(action, audience, { ...base, to: recipient.email });
    if (message) await mailer().send(message);
  }
};

export const bookingOutboxHandlers: Record<string, OutboxHandler> = {
  [REALTIME_EVENT]: publishBookingChange,
  [NOTIFY_EVENT]: notifyOtherParty,
};
