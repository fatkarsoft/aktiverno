import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putPrices } from '@/app/api/v1/activities/[id]/prices/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { GET as getAudit } from '@/app/api/v1/admin/audit/route';
import {
  DELETE as endSupport,
  GET as getSupport,
  POST as startSupport,
} from '@/app/api/v1/admin/organizations/[id]/support-access/route';
import { GET as supportBooking } from '@/app/api/v1/admin/organizations/[id]/support/bookings/[bookingId]/route';
import { GET as supportBookings } from '@/app/api/v1/admin/organizations/[id]/support/bookings/route';
import { DELETE as revokeSessions } from '@/app/api/v1/admin/users/[id]/sessions/route';
import { POST as userLink } from '@/app/api/v1/admin/users/[id]/set-password-link/route';
import { GET as getUser, PATCH as patchUser } from '@/app/api/v1/admin/users/[id]/route';
import { GET as listUsers } from '@/app/api/v1/admin/users/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { GET as getMe } from '@/app/api/v1/me/route';
import { GET as ownSupportAccesses } from '@/app/api/v1/organization/support-accesses/route';
import { db, inTransaction } from '@/infrastructure/database/client';
import { findOrCreateUser } from '@/modules/identity';
import { addDays } from '@/modules/reservations';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, PASSWORD, platformAdmin, verifiedUser, type TestUser } from './api-client';
import { authRequest, CookieJar, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-011 (without subscriptions): user management, audit viewer, support access. */
describe('platform administration', () => {
  let admin: TestUser;
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
    admin = await platformAdmin();
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return status === 204 ? null : response.json();
  };
  const org = async (kind: 'PROVIDER' | 'AGENCY', name: string) => {
    const user = await verifiedUser(undefined, `${name} Owner`);
    const { organizationId } = await createOrganization(user, { kind, name: `${name} ${Math.random()}` });
    return { ...user, organizationId };
  };
  const signInStatus = (email: string, jar = new CookieJar()) =>
    authRequest('/api/auth/sign-in/email', { body: { email, password: PASSWORD }, jar });

  it('lists, searches and blocks users; a blocked user is signed out and cannot sign in', async () => {
    const op = await org('PROVIDER', 'Kullanici Org');
    // only platform admins
    expect((await call(listUsers, op.jar)).status).toBe(404);
    expect((await call(getUser, op.jar, { id: op.id })).status).toBe(404);

    const found = await ok(await call(listUsers, admin.jar, { query: `q=${encodeURIComponent(op.email)}` }));
    expect(found.data).toEqual([
      expect.objectContaining({
        userId: op.id,
        blocked: false,
        passwordSet: true,
        memberships: [expect.objectContaining({ organizationId: op.organizationId, role: 'owner', kind: 'PROVIDER' })],
      }),
    ]);
    const detail = await ok(await call(getUser, admin.jar, { id: op.id }));
    expect(detail).toMatchObject({ userId: op.id, activeSessions: 1, blockedAt: null });

    // block: sessions end at once, sign-in refused with a distinct code (only after the right password)
    expect((await call(getMe, op.jar)).status).toBe(200);
    const blocked = await ok(await call(patchUser, admin.jar, { id: op.id, method: 'PATCH', body: { blocked: true } }));
    expect(blocked).toMatchObject({ blocked: true, activeSessions: 0 });
    expect((await call(getMe, op.jar)).status).toBe(401);
    const refused = await signInStatus(op.email);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'ACCOUNT_DISABLED' });
    const wrong = await authRequest('/api/auth/sign-in/email', {
      body: { email: op.email, password: 'wrong-pass-123' },
    });
    expect(wrong.status).toBe(401); // a guesser learns nothing about the block
    const blockedList = await ok(await call(listUsers, admin.jar, { query: 'status=blocked' }));
    expect(blockedList.data.map((u: { userId: string }) => u.userId)).toContain(op.id);

    // a session that slipped in while blocked (sign-in racing the block) is refused and does not survive the unblock
    const raced = await db().session.create({
      data: { id: uuidv7(), userId: op.id, token: `raced-${uuidv7()}`, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    // unblock: signing in works again; "sign out everywhere" ends the new session
    await ok(await call(patchUser, admin.jar, { id: op.id, method: 'PATCH', body: { blocked: false } }));
    expect(await db().session.findUnique({ where: { id: raced.id } })).toBeNull();
    const jar = new CookieJar();
    expect((await signInStatus(op.email, jar)).status).toBe(200);
    // unblocking an active account changes nothing: its session stays
    await ok(await call(patchUser, admin.jar, { id: op.id, method: 'PATCH', body: { blocked: false } }));
    expect((await call(getMe, jar)).status).toBe(200);
    expect(await ok(await call(revokeSessions, admin.jar, { id: op.id, method: 'DELETE' }))).toEqual({
      sessionsRevoked: 1,
    });
    expect((await call(getMe, jar)).status).toBe(401);

    // platform admin accounts are not managed here
    expect((await call(patchUser, admin.jar, { id: admin.id, method: 'PATCH', body: { blocked: true } })).status).toBe(
      409,
    );

    const audit = await db().auditLog.findMany({
      where: { targetType: 'user', targetId: op.id, actorUserId: admin.id },
      orderBy: { occurredAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['user.viewed', 'user.blocked', 'user.unblocked', 'user.sessions_revoked']),
    );
    expect(audit.find((a) => a.action === 'user.blocked')).toMatchObject({
      organizationId: op.organizationId,
      actorType: 'PLATFORM_ADMIN',
    });
  });

  it('issues a set-password link to a user without a password, never to one with a password', async () => {
    const email = uniqueEmail();
    const { userId } = await inTransaction((tx) => findOrCreateUser(tx, { name: 'Yeni', email }));
    const link = await ok(await call(userLink, admin.jar, { id: userId, method: 'POST' }), 201);
    expect(link.url).toContain('/set-password?token=');
    const withPassword = await verifiedUser();
    const again = await call(userLink, admin.jar, { id: withPassword.id, method: 'POST' });
    expect(again.status).toBe(409);
    expect((await call(userLink, admin.jar, { id: admin.id, method: 'POST' })).status).toBe(404);
  });

  it('shows the audit log with filters and pages; viewing it is audited', async () => {
    const op = await org('PROVIDER', 'Kayit Org');
    expect((await call(getAudit, op.jar)).status).toBe(404);
    // a first view adds `platform.audit_viewed` next to `organization.created`: two entries to page through
    await ok(await call(getAudit, admin.jar, { query: `organizationId=${op.organizationId}` }));
    const page = await ok(
      await call(getAudit, admin.jar, { query: `organizationId=${op.organizationId}&views=true&limit=1` }),
    );
    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({
      organization: { organizationId: op.organizationId },
    });
    expect(page.nextCursor).toEqual(expect.any(String));
    const next = await ok(
      await call(getAudit, admin.jar, {
        query: `organizationId=${op.organizationId}&views=true&limit=1&cursor=${page.nextCursor}`,
      }),
    );
    expect(next.data[0].id).not.toBe(page.data[0].id);
    const created = await ok(
      await call(getAudit, admin.jar, { query: `organizationId=${op.organizationId}&action=organization.` }),
    );
    expect(created.data).toEqual([
      expect.objectContaining({ actorType: 'PLATFORM_ADMIN', actor: expect.objectContaining({ userId: admin.id }) }),
    ]);
    // the views above are themselves in the log
    const views = await db().auditLog.count({
      where: { actorUserId: admin.id, action: 'platform.audit_viewed', organizationId: op.organizationId },
    });
    expect(views).toBeGreaterThanOrEqual(3);
    // admins' page views are hidden unless asked for
    const plain = await ok(await call(getAudit, admin.jar, { query: `organizationId=${op.organizationId}` }));
    expect(plain.data.map((e: { action: string }) => e.action)).toEqual(['organization.created']);
    // invalid filters are refused, not passed to the database
    expect((await call(getAudit, admin.jar, { query: 'action=DROP%20TABLE' })).status).toBe(422);
    for (const bad of ['from=2026-02-30', 'to=2026-02-30', 'to=2026-99-99', 'from=2026-13-01']) {
      expect((await call(getAudit, admin.jar, { query: bad })).status).toBe(422);
    }
  });

  it('reads bookings only under an open, audited, time-limited support access', async () => {
    const op = await org('PROVIDER', 'Destek Org');
    const tomorrow = addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), 1);
    const activityId = await balloon(op.jar, tomorrow);
    const session = await db().activitySession.findFirstOrThrow({ where: { activityId } });
    const booking = await ok(
      await call(postBooking, op.jar, {
        body: {
          activityId,
          sessionId: session.id,
          lines: [{ categoryCode: 'ADULT', quantity: 2 }],
          leadGuestName: 'Destek Misafir',
          leadGuestPhone: '+90 555 000 00 00',
        },
      }),
      201,
    );
    const params = { id: op.organizationId };
    const listQuery = `from=${tomorrow}&to=${tomorrow}`;

    // no access yet: refused
    const before = await call(supportBookings, admin.jar, { params, query: listQuery });
    expect(before.status).toBe(403);
    expect(await before.json()).toMatchObject({ reason: 'SUPPORT_ACCESS_REQUIRED' });
    // tenants cannot use the admin endpoints
    expect(
      (await call(startSupport, op.jar, { params, body: { reason: 'Destek talebi #1', minutes: 30 } })).status,
    ).toBe(404);
    // a reason is required
    expect((await call(startSupport, admin.jar, { params, body: { reason: 'kısa', minutes: 30 } })).status).toBe(422);
    expect(
      (await call(startSupport, admin.jar, { params, body: { reason: 'Destek talebi #1', minutes: 45 } })).status,
    ).toBe(422);

    const access = await ok(
      await call(startSupport, admin.jar, {
        params,
        body: { reason: 'Destek talebi #1: randevu görünmüyor', minutes: 30 },
      }),
      201,
    );
    expect(access).toMatchObject({ active: true, reason: 'Destek talebi #1: randevu görünmüyor' });
    expect(
      (await call(startSupport, admin.jar, { params, body: { reason: 'İkinci erişim deneme', minutes: 30 } })).status,
    ).toBe(409);
    expect(await ok(await call(getSupport, admin.jar, { params }))).toMatchObject({ mine: { id: access.id } });
    // still found when 20 newer accesses by other admins push it out of the recent list
    const otherAdmin = await verifiedUser(undefined, 'Other Admin');
    const later = new Date(Date.now() + 1000);
    await db().supportAccess.createMany({
      data: Array.from({ length: 20 }, () => ({
        id: uuidv7(),
        organizationId: op.organizationId,
        adminUserId: otherAdmin.id,
        reason: 'Başka bir destek talebi',
        startedAt: later,
        expiresAt: new Date(later.getTime() + 60_000),
        endedAt: later,
      })),
    });
    const crowded = await ok(await call(getSupport, admin.jar, { params }));
    expect(crowded.recent.map((a: { id: string }) => a.id)).not.toContain(access.id);
    expect(crowded.mine).toMatchObject({ id: access.id });

    const list = await ok(await call(supportBookings, admin.jar, { params, query: listQuery }));
    expect(list.data.map((b: { id: string }) => b.id)).toEqual([booking.id]);
    const one = await ok(await call(supportBooking, admin.jar, { params: { ...params, bookingId: booking.id } }));
    expect(one.booking).toMatchObject({ id: booking.id, leadGuestName: 'Destek Misafir' });
    expect(one.history.map((h: { action: string }) => h.action)).toContain('booking.created');

    // another organization's booking is not reachable through this access
    const other = await org('PROVIDER', 'Baska Org');
    expect(
      (await call(supportBooking, admin.jar, { params: { id: other.organizationId, bookingId: booking.id } })).status,
    ).toBe(403);

    // every read is audited on the organization with the access id
    const reads = await db().auditLog.findMany({
      where: { organizationId: op.organizationId, action: { startsWith: 'support.' } },
      orderBy: { occurredAt: 'asc' },
    });
    expect(reads.map((r) => r.action)).toEqual([
      'support.access_started',
      'support.bookings_viewed',
      'support.booking_viewed',
    ]);
    expect(reads[2]!.changes).toMatchObject({ supportAccessId: access.id });

    // the owner sees who looked and why, the whole history page by page
    const seen = await ok(await call(ownSupportAccesses, op.jar, { query: 'limit=20' }));
    expect(seen.data).toHaveLength(20);
    expect(seen.data.map((a: { id: string }) => a.id)).not.toContain(access.id);
    const older = await ok(await call(ownSupportAccesses, op.jar, { query: `limit=20&cursor=${seen.nextCursor}` }));
    expect(older.data).toEqual([expect.objectContaining({ id: access.id, admin: 'Platform Admin', active: true })]);
    expect(older.nextCursor).toBeNull();

    // ending (or expiry) closes the door
    await ok(await call(endSupport, admin.jar, { params, method: 'DELETE' }), 204);
    expect((await call(supportBookings, admin.jar, { params, query: listQuery })).status).toBe(403);
    const again = await ok(
      await call(startSupport, admin.jar, { params, body: { reason: 'Destek talebi #2: tekrar bakış', minutes: 30 } }),
      201,
    );
    await db().supportAccess.update({ where: { id: again.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(supportBookings, admin.jar, { params, query: listQuery })).status).toBe(403);
  });

  async function balloon(jar: Jar, day: string): Promise<string> {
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
    return id;
  }
});
