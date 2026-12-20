import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { DELETE as deleteDevices, POST as postDevice } from '@/app/api/v1/me/devices/route';
import { db } from '@/infrastructure/database/client';
import { setMailerForTests } from '@/infrastructure/email/mailer';
import { dispatchOutbox } from '@/infrastructure/outbox/outbox';
import { setPushSenderForTests, type PushMessage, type PushResult } from '@/infrastructure/push/push';
import { setRealtimeForTests } from '@/infrastructure/realtime/realtime';
import { outboxHandlers } from '@/worker/handlers';
import { call, signIn, verifiedUser } from './api-client';
import { authRequest, restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, dayAhead, ok, organization, type Jar } from './fixtures';

/** SPR-015-T006: phones registered per session receive pushes for the same booking events as the emails. */
describe('push notifications (ADR-0017)', () => {
  const pushed: PushMessage[] = [];
  let reply: (m: PushMessage) => PushResult['status'] = () => 'ok';

  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
    setMailerForTests({ send: async () => undefined });
    setRealtimeForTests({ enabled: false, publish: async () => undefined }, undefined);
  });
  afterAll(async () => {
    setPushSenderForTests(undefined);
    setMailerForTests(undefined);
    setRealtimeForTests(undefined, undefined);
    await db().$disconnect();
    await restoreAuth();
  });
  afterEach(() => {
    pushed.length = 0;
    reply = () => 'ok';
  });
  const capture = () =>
    setPushSenderForTests({
      send: async (messages) => {
        pushed.push(...messages);
        return messages.map((m) => ({ token: m.to, status: reply(m) }));
      },
    });
  const drain = async () => {
    for (let i = 0; i < 50; i++) {
      const r = await dispatchOutbox(outboxHandlers, { batchSize: 50 });
      if (r.processed + r.retried + r.failed === 0) return;
    }
  };
  const token = () => `ExponentPushToken[${crypto.randomUUID().replace(/-/g, '')}]`;
  const register = (jar: Jar, t: string, platform = 'android') =>
    call(postDevice, jar, { body: { token: t, platform } });
  const day = dayAhead(6);
  const request = (activityId: string) => ({
    activityId,
    start: `${day}T10:00`,
    units: 1,
    participants: 2,
    leadGuestName: 'Gizli Misafir',
    leadGuestPhone: '+90 555 111 22 33',
  });

  it('registers a phone for the signed-in session and refuses anything that is not an Expo token', async () => {
    const user = await verifiedUser();
    const t = token();
    expect((await register(user.jar, t)).status).toBe(204);
    expect((await register(user.jar, t, 'ios')).status).toBe(204); // same install again: updated, not duplicated
    expect(await db().pushDevice.findMany({ where: { token: t } })).toMatchObject([
      { userId: user.id, platform: 'ios' },
    ]);
    expect((await register(user.jar, 'not-a-token')).status).toBe(422);
    expect((await register(user.jar, token(), 'windows')).status).toBe(422);
    const anonymous = new (user.jar.constructor as new () => Jar)();
    expect((await register(anonymous, token())).status).toBe(401);
  });

  it('pushes the event to the other party without personal data, opens the booking, and skips the actor', async () => {
    capture();
    const op = await organization();
    const agency = await organization('AGENCY');
    const providerPhone = token();
    const agencyPhone = token();
    expect((await register(op.jar, providerPhone)).status).toBe(204);
    expect((await register(agency.jar, agencyPhone)).status).toBe(204);
    const a = await activity(op.jar, { units: 3 });
    await drain();
    pushed.length = 0;

    const b = await ok(await agencyBook(agency.jar, op.organizationId, request(a.activityId)), 201);
    await drain();
    expect(pushed).toEqual([
      {
        to: providerPhone,
        title: 'Aktiverno',
        body: `Yeni randevu talebi — No ${b.number}`,
        data: { bookingId: b.id },
      },
    ]);
    const text = JSON.stringify(pushed);
    for (const secret of ['Gizli Misafir', '555 111 22 33', agency.email, op.email]) expect(text).not.toContain(secret);
  });

  it('stops pushing to a phone after sign-out, unregistering or when Expo reports the token gone', async () => {
    capture();
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 5 });
    const signedOut = token();
    const unregistered = token();
    const gone = token();
    const kept = token();
    const second = await signIn(op.email); // a second phone of the same user (own session)
    const third = await signIn(op.email);
    const fourth = await signIn(op.email);
    expect((await register(op.jar, signedOut)).status).toBe(204);
    expect((await register(second, unregistered)).status).toBe(204);
    expect((await register(third, gone)).status).toBe(204);
    expect((await register(fourth, kept)).status).toBe(204);

    expect((await authRequest('/api/auth/sign-out', { body: {}, jar: op.jar })).status).toBe(200);
    expect(await db().pushDevice.count({ where: { token: signedOut } })).toBe(0); // removed with its session
    expect((await call(deleteDevices, second, { method: 'DELETE' })).status).toBe(204);
    expect(await db().pushDevice.count({ where: { token: unregistered } })).toBe(0);

    reply = (m) => (m.to === gone ? 'invalid-token' : 'ok');
    await drain();
    pushed.length = 0;
    await ok(await agencyBook(agency.jar, op.organizationId, request(a.activityId)), 201);
    await drain();
    expect(pushed.map((m) => m.to).sort()).toEqual([gone, kept].sort());
    expect(await db().pushDevice.count({ where: { token: gone } })).toBe(0);
    expect(await db().pushDevice.count({ where: { token: kept } })).toBe(1);
  });

  it('never fails the event (or repeats its emails) when push fails', async () => {
    const sentEmails: string[] = [];
    setMailerForTests({ send: async (m) => void sentEmails.push(m.subject) });
    setPushSenderForTests({
      send: async () => {
        throw new Error('expo down');
      },
    });
    try {
      const op = await organization();
      const agency = await organization('AGENCY');
      expect((await register(op.jar, token())).status).toBe(204);
      const a = await activity(op.jar, { units: 2 });
      await drain();
      sentEmails.length = 0;
      const b = await ok(await agencyBook(agency.jar, op.organizationId, request(a.activityId)), 201);
      await drain();
      expect(sentEmails).toEqual([`Aktiverno — Yeni randevu talebi — No ${b.number}`]);
      expect(await db().outboxEvent.count({ where: { aggregateId: b.id, status: { not: 'PROCESSED' } } })).toBe(0);
    } finally {
      setMailerForTests({ send: async () => undefined });
    }
  });
});
