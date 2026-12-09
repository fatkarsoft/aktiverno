import { PubbServer } from '@pubb/sdk/server';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putPrices } from '@/app/api/v1/activities/[id]/prices/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { PATCH as patchBooking } from '@/app/api/v1/bookings/[id]/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postAgencyBooking } from '@/app/api/v1/providers/[providerId]/bookings/route';
import { POST as postRealtimeAuth } from '@/app/api/realtime/auth/route';
import { db } from '@/infrastructure/database/client';
import { setMailerForTests, type EmailMessage } from '@/infrastructure/email/mailer';
import { dispatchOutbox } from '@/infrastructure/outbox/outbox';
import { setRealtimeForTests } from '@/infrastructure/realtime/realtime';
import { addDays } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { uuidv7 } from '@/shared/ids';
import { utcToWallTime } from '@/shared/zoned-time';
import { outboxHandlers } from '@/worker/handlers';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-009: booking emails to the other party and realtime "refetch" events; channel authorization. */
describe('booking notifications and realtime', () => {
  const sent: EmailMessage[] = [];
  const published: { channels: readonly string[]; event: string; data: unknown; key: string }[] = [];
  const signer = new PubbServer({ appId: 'test-app', key: 'test-key', secret: 'test-secret-value' });

  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    setMailerForTests(undefined);
    setRealtimeForTests(undefined, undefined);
    await db().$disconnect();
    await restoreAuth();
  });
  afterEach(() => {
    sent.length = 0;
    published.length = 0;
  });
  const capture = () => {
    setMailerForTests({ send: async (m) => void sent.push(m) });
    setRealtimeForTests(
      {
        enabled: true,
        publish: async (channels, event, data, key) => void published.push({ channels, event, data, key }),
      },
      signer,
    );
  };
  const drain = async () => {
    for (let i = 0; i < 50; i++) {
      const r = await dispatchOutbox(outboxHandlers, { batchSize: 50 });
      if (r.processed + r.retried + r.failed === 0) return;
    }
  };

  type Jar = Parameters<typeof call>[1];
  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const day = addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), 5);
  const org = async (kind: 'PROVIDER' | 'AGENCY') => {
    const user = await verifiedUser();
    const { organizationId } = await createOrganization(user, { kind, name: `${kind} ${Math.random()}` });
    return { ...user, organizationId };
  };
  /** Another verified member of the organization with the given role. */
  const member = async (organizationId: string, role: string) => {
    const user = await verifiedUser();
    await db().member.create({ data: { id: uuidv7(), organizationId, userId: user.id, role } });
    return user;
  };
  async function balloon(jar: Jar) {
    const { id } = await ok(
      await call(postActivity, jar, {
        body: { type: 'Balon', name: 'Balon', bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' },
      }),
      201,
    );
    await ok(
      await call(patchActivity, jar, {
        id,
        method: 'PATCH',
        body: { durationMinutes: 60, sessionCapacity: 10, maxParticipantsPerBooking: 10 },
      }),
    );
    await ok(
      await call(putPrices, jar, {
        id,
        method: 'PUT',
        body: { prices: [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 100_000 }] },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    await ok(
      await call(postSchedule, jar, {
        id,
        body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['09:00'] },
      }),
      201,
    );
    const session = await db().activitySession.findFirstOrThrow({ where: { activityId: id } });
    return { activityId: id as string, sessionId: session.id };
  }
  const body = (a: { activityId: string; sessionId: string }) => ({
    activityId: a.activityId,
    sessionId: a.sessionId,
    lines: [{ categoryCode: 'ADULT', quantity: 2 }],
    leadGuestName: 'Gizli Misafir',
    leadGuestPhone: '+90 555 000 00 00',
  });
  const agencyBook = async (jar: Jar, providerId: string, payload: Record<string, unknown>) =>
    ok(
      await postAgencyBooking(
        new Request(`${BASE_URL}/api/v1/providers/${providerId}/bookings`, {
          method: 'POST',
          headers: { cookie: jar.header(), origin: BASE_URL, 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ providerId }) },
      ),
      201,
    );

  it('emails the other party only, without guest data, and publishes refetch events by channel', async () => {
    const op = await org('PROVIDER');
    const staff = await member(op.organizationId, 'reservationStaff');
    const operations = await member(op.organizationId, 'operationsStaff'); // cannot decide → no mail
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    await drain();
    capture();

    const b = await agencyBook(agency.jar, op.organizationId, body(a));
    await drain();
    const toProvider = sent.filter((m) => m.subject.includes(b.reference));
    expect(toProvider.map((m) => m.to).sort()).toEqual([op.email, staff.email].sort());
    expect(toProvider[0]!.subject).toBe(`Aktiverno — Yeni randevu talebi — ${b.reference}`);
    expect(toProvider[0]!.text).toContain(`/bookings/${b.id}`);
    expect(toProvider.map((m) => m.text + m.html).join('')).not.toMatch(/Gizli Misafir|555 000/);
    expect(sent.some((m) => m.to === operations.email || m.to === agency.email)).toBe(false);
    const forBooking = published.filter((p) => (p.data as { bookingId?: string }).bookingId === b.id);
    expect(forBooking).toEqual([
      expect.objectContaining({
        channels: [`private-org-${op.organizationId}`, `private-org-${agency.organizationId}`],
        event: 'booking.changed',
      }),
    ]);
    expect(published).toContainEqual(
      expect.objectContaining({
        channels: [`private-org-${op.organizationId}`, `private-availability-${op.organizationId}`],
        event: 'availability.changed',
        data: { activityId: a.activityId },
      }),
    );

    sent.length = 0;
    await ok(await call(postConfirm, staff.jar, { id: b.id, body: {} }));
    await drain();
    const toAgency = sent.filter((m) => m.subject.includes(b.reference));
    expect(toAgency.map((m) => m.to)).toEqual([agency.email]);
    expect(toAgency[0]!.subject).toBe(`Aktiverno — Randevunuz onaylandı — ${b.reference}`);
  });

  it('describes each action as it was, and tells the agency about a new price', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, body(a));
    await drain();
    capture();
    sent.length = 0;
    // Confirm, then change the total before the worker runs: the confirmation mail keeps the confirmed total.
    await ok(await call(postConfirm, op.jar, { id: b.id, body: {} }));
    await ok(await call(patchBooking, op.jar, { id: b.id, method: 'PATCH', body: { totalMinor: 150_000 } }));
    await drain();
    const mails = sent.filter((m) => m.subject.includes(b.reference));
    expect(mails.map((m) => m.subject)).toEqual([
      `Aktiverno — Randevunuz onaylandı — ${b.reference}`,
      `Aktiverno — Randevunuzun tutarı değişti — ${b.reference}`,
    ]);
    expect(mails[0]!.text).toContain('2.000 TL');
    expect(mails[1]!.text).toContain('1.500 TL');
    // Guest details alone are no news for the agency.
    sent.length = 0;
    await ok(await call(patchBooking, op.jar, { id: b.id, method: 'PATCH', body: { notes: 'Kapıda bekleyin' } }));
    await drain();
    expect(sent.filter((m) => m.subject.includes(b.reference))).toEqual([]);
  });

  it('still renders events queued before snapshots existed', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, body(a));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: {} }));
    await ok(
      await call(patchBooking, agency.jar, {
        id: b.id,
        method: 'PATCH',
        body: { sessionId: a.sessionId, lines: [{ categoryCode: 'ADULT', quantity: 3 }] },
      }),
    );
    await drain();
    capture();
    sent.length = 0;
    const change = await db().bookingChange.findFirstOrThrow({ where: { bookingId: b.id, status: 'PENDING' } });
    await db().outboxEvent.create({
      data: {
        id: uuidv7(),
        type: 'booking.notify',
        organizationId: op.organizationId,
        aggregateType: 'booking',
        aggregateId: b.id,
        payload: {
          bookingId: b.id,
          action: 'booking.change_requested',
          audience: 'PROVIDER',
          actorUserId: null,
          changeId: change.id,
        },
      },
    });
    await drain();
    const mail = sent.find((m) => m.subject.includes(b.reference))!;
    expect(mail.text).toContain('İstenen: Balon');
    expect(mail.text).toContain('3 kişi');
  });

  it('sends no email for the provider’s own direct bookings', async () => {
    const op = await org('PROVIDER');
    const a = await balloon(op.jar);
    await drain();
    capture();
    const b = await ok(await call(postBooking, op.jar, { body: body(a) }), 201);
    await drain();
    expect(sent.filter((m) => m.subject.includes(b.reference))).toEqual([]);
    expect(await db().outboxEvent.count({ where: { aggregateId: b.id, type: 'booking.notify' } })).toBe(0);
  });

  it('signs only channels the user may listen to', async () => {
    const op = await org('PROVIDER');
    const otherProvider = await org('PROVIDER');
    const suspended = await org('PROVIDER');
    await db().organizationProfile.update({
      where: { organizationId: suspended.organizationId },
      data: { status: 'SUSPENDED' },
    });
    const agency = await org('AGENCY');
    capture();
    const auth = (jar: Jar, channel: string) =>
      call(postRealtimeAuth, jar, { body: { socket_id: '123.456', channel_name: channel } });

    const own = await ok(await auth(op.jar, `private-org-${op.organizationId}`));
    expect(own.auth).toMatch(/^test-key:[0-9a-f]{64}$/);
    expect((await auth(op.jar, `private-availability-${op.organizationId}`)).status).toBe(200);
    expect((await auth(op.jar, `private-org-${agency.organizationId}`)).status).toBe(403);
    expect((await auth(op.jar, `private-availability-${otherProvider.organizationId}`)).status).toBe(403);
    expect((await auth(agency.jar, `private-availability-${op.organizationId}`)).status).toBe(200);
    expect((await auth(agency.jar, `private-availability-${suspended.organizationId}`)).status).toBe(403);
    expect((await auth(agency.jar, `private-availability-${agency.organizationId}`)).status).toBe(403);
    expect((await auth(agency.jar, 'notifications')).status).toBe(422);

    setRealtimeForTests(undefined, null);
    expect((await auth(op.jar, `private-org-${op.organizationId}`)).status).toBe(503);
  });
});
