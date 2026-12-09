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
  // Details as of the action (snapshot in the event); the current row only for the fixed identity of the booking.
  const p = event.payload as Record<string, unknown>;
  const date = (key: string) => (typeof p[key] === 'string' ? new Date(p[key]) : null);
  const num = (key: string) => (typeof p[key] === 'number' ? p[key] : null);
  const startsAt = date('startsAt') ?? booking.startsAt;
  const endsAt = date('endsAt') ?? booking.endsAt;
  // Events queued before snapshots existed (no `startsAt`): read the details from the current rows, as before.
  const legacy = !('startsAt' in p);
  const changeId = str(event.payload, 'changeId');
  const legacyChange = legacy && changeId ? await db().bookingChange.findUnique({ where: { id: changeId } }) : null;
  const hold = legacy ? booking.holdExpiresAt : date('holdExpiresAt');
  const changeStartsAt = legacyChange?.startsAt ?? date('changeStartsAt');
  const changeEndsAt = legacyChange?.endsAt ?? date('changeEndsAt');
  const changeHold = legacyChange?.holdExpiresAt ?? date('changeHoldExpiresAt');
  const legacyReason =
    action === 'booking.change_rejected' ? (legacyChange?.decisionReason ?? null) : booking.cancelReason;
  const base: Omit<BookingEmailData, 'to'> = {
    link: `${serverEnv().BETTER_AUTH_URL.replace(/\/$/, '')}/bookings/${booking.id}`,
    reference: booking.reference,
    activityName: activities.get(booking.activityId) ?? 'Aktivite',
    providerName: orgNames.get(booking.organizationId) ?? 'Organizasyon',
    agencyName: orgNames.get(booking.agencyOrganizationId) ?? 'Acente',
    when: range(startsAt, endsAt),
    amount: amountOf({
      units: num('units') ?? booking.units,
      participants: num('participants') ?? booking.participants,
    }),
    totalMinor: num('totalMinor') ?? booking.totalMinor,
    holdUntil: hold ? formatWallTime(utcToWallTime(hold, TIME_ZONE)) : null,
    reason: legacy ? legacyReason : str(event.payload, 'reason'),
    change:
      changeStartsAt && changeEndsAt && changeHold
        ? {
            when: range(changeStartsAt, changeEndsAt),
            amount: amountOf(
              legacyChange ?? { units: num('changeUnits') ?? 0, participants: num('changeParticipants') ?? 0 },
            ),
            totalMinor: legacyChange?.listTotalMinor ?? num('changeTotalMinor') ?? 0,
            holdUntil: formatWallTime(utcToWallTime(changeHold, TIME_ZONE)),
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
