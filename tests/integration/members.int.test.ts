import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getMe } from '@/app/api/v1/me/route';
import { POST as postActive } from '@/app/api/v1/me/active-organization/route';
import { GET as listMembers, POST as postMember } from '@/app/api/v1/members/route';
import { DELETE as deleteMember, PATCH as patchMember } from '@/app/api/v1/members/[id]/route';
import { POST as postLink } from '@/app/api/v1/members/[id]/set-password-link/route';
import { db, inTransaction } from '@/infrastructure/database/client';
import { dispatchOutbox, enqueueEvent } from '@/infrastructure/outbox/outbox';
import { uuidv7 } from '@/shared/ids';
import { findOrCreateUser, issueSetPasswordLink } from '@/modules/identity';
import { createOrganization, setPassword, signIn, verifiedUser, type TestUser } from './api-client';
import { BASE_URL, CookieJar, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/**
 * Members (FR-ORG-04/05, ADR-0012: owners add people directly with a set-password link), the last-owner rule and the
 * outbox dispatcher against the real database.
 */
type Handler = (request: Request, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;

describe('members', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const call = (handler: Handler, jar: CookieJar, init: { method?: string; body?: unknown; id?: string } = {}) => {
    const headers = new Headers({ cookie: jar.header(), origin: BASE_URL });
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    return handler(
      new Request(`${BASE_URL}/api/v1/test`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      { params: Promise.resolve<Record<string, string>>(init.id ? { id: init.id } : {}) },
    );
  };

  async function owner(name = 'Antalya ATV Tours') {
    const user = await verifiedUser();
    const org = await createOrganization(user, { name });
    return { ...user, ...org };
  }

  const add = (jar: CookieJar, email: string, role = 'reservationStaff', name = 'Yeni Personel') =>
    call(postMember, jar, { body: { name, email, role } });

  /** Add a person and let them set their password and sign in. */
  async function addAndJoin(by: TestUser, role: string): Promise<TestUser & { memberId: string }> {
    const email = uniqueEmail();
    const body = await (await add(by.jar, email, role)).json();
    await setPassword(body.setPasswordLink.url);
    return { id: body.member.userId, email, memberId: body.member.memberId, jar: await signIn(email) };
  }

  it('adds a person with a set-password link; they set a password and land in the organization', async () => {
    const o = await owner();
    const email = uniqueEmail();
    const response = await add(o.jar, email.toUpperCase(), 'reservationStaff', 'Ivan Personel');
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      member: { email, name: 'Ivan Personel', role: 'reservationStaff', passwordSet: false },
      setPasswordLink: { url: expect.stringMatching(/\/set-password\?token=/) },
    });

    let members = (await (await call(listMembers, o.jar)).json()).data;
    expect(members.map((m: { role: string; passwordSet: boolean }) => [m.role, m.passwordSet])).toEqual([
      ['owner', true],
      ['reservationStaff', false],
    ]);

    // a lost link is replaced; the old one stops working
    const renewed = await call(postLink, o.jar, { id: body.member.memberId, method: 'POST' });
    expect(renewed.status).toBe(201);
    expect((await setPassword(body.setPasswordLink.url)).status).toBe(400);
    expect((await setPassword((await renewed.json()).url)).status).toBe(200);
    const jar = await signIn(email);
    const me = await (await call(getMe, jar)).json();
    expect(me.activeOrganizationId).toBe(o.organizationId);
    expect(me.memberships[0]).toMatchObject({ roles: ['reservationStaff'] });

    members = (await (await call(listMembers, o.jar)).json()).data;
    expect(members[1].passwordSet).toBe(true);
    const again = await call(postLink, o.jar, { id: body.member.memberId, method: 'POST' });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ reason: 'PASSWORD_ALREADY_SET' });

    const actions = (
      await db().auditLog.findMany({ where: { organizationId: o.organizationId }, orderBy: { occurredAt: 'asc' } })
    ).map((a) => a.action);
    expect(actions).toEqual(['organization.created', 'member.added', 'member.set_password_link_issued']);
  });

  it('adds only new addresses: no existing account can be attached or taken over by a tenant', async () => {
    const o = await owner();
    const dup = await add(o.jar, o.email);
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ reason: 'ALREADY_MEMBER' });

    const other = await owner('Other Org');
    const loner = await verifiedUser();
    // a bootstrapped platform admin who has not set a password yet (the attack an attach rule would allow)
    const adminEmail = uniqueEmail();
    const { userId: adminId } = await inTransaction((tx) => findOrCreateUser(tx, { name: 'Admin', email: adminEmail }));
    await db().user.update({ where: { id: adminId }, data: { isPlatformAdmin: true } });
    const adminLink = await issueSetPasswordLink(adminId);
    for (const email of [other.email, loner.email, adminEmail]) {
      const refused = await add(o.jar, email);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ reason: 'EMAIL_IN_USE' });
    }
    expect(await db().member.count({ where: { organizationId: o.organizationId } })).toBe(1);
    expect((await setPassword(adminLink.url)).status).toBe(200); // the admin's own link was not replaced
    expect((await add(o.jar, 'not-an-email')).status).toBe(422);
  });

  it('enforces roles: staff cannot add; managers cannot touch owners; the last owner stays', async () => {
    const o = await owner();
    const manager = await addAndJoin(o, 'manager');
    const staff = await addAndJoin(o, 'reservationStaff');

    expect((await add(staff.jar, uniqueEmail())).status).toBe(403);
    expect(
      (await call(patchMember, staff.jar, { id: manager.memberId, method: 'PATCH', body: { role: 'salesStaff' } }))
        .status,
    ).toBe(403);

    const escalate = await add(manager.jar, uniqueEmail(), 'owner');
    expect(escalate.status).toBe(403);
    expect(await escalate.json()).toMatchObject({ reason: 'OWNER_ROLE_RESERVED' });
    const ownerMemberId = (await db().member.findFirstOrThrow({ where: { userId: o.id } })).id;
    expect((await call(deleteMember, manager.jar, { id: ownerMemberId, method: 'DELETE' })).status).toBe(403);
    expect(
      (await call(patchMember, manager.jar, { id: staff.memberId, method: 'PATCH', body: { role: 'operationsStaff' } }))
        .status,
    ).toBe(200);

    const demoteLast = await call(patchMember, o.jar, {
      id: ownerMemberId,
      method: 'PATCH',
      body: { role: 'manager' },
    });
    expect(demoteLast.status).toBe(409);
    expect(await demoteLast.json()).toMatchObject({ reason: 'LAST_OWNER' });
    expect((await call(deleteMember, o.jar, { id: ownerMemberId, method: 'DELETE' })).status).toBe(409);

    // promote the manager to owner, then the first owner may leave
    expect(
      (await call(patchMember, o.jar, { id: manager.memberId, method: 'PATCH', body: { role: 'owner' } })).status,
    ).toBe(200);
    expect((await call(deleteMember, o.jar, { id: ownerMemberId, method: 'DELETE' })).status).toBe(204);
    expect((await (await call(getMe, o.jar)).json()).memberships).toEqual([]);

    // staff may leave on their own; members of other organizations are invisible
    const outsider = await owner('Outsider Org');
    expect((await call(deleteMember, outsider.jar, { id: staff.memberId, method: 'DELETE' })).status).toBe(404);
    expect((await call(postLink, outsider.jar, { id: staff.memberId, method: 'POST' })).status).toBe(404);
    expect((await call(deleteMember, staff.jar, { id: staff.memberId, method: 'DELETE' })).status).toBe(204);
    const remaining = await db().member.findMany({ where: { organizationId: o.organizationId } });
    expect(remaining.map((m) => m.userId)).toEqual([manager.id]);
  });

  it('keeps one owner when two owners demote each other concurrently', async () => {
    const a = await owner();
    const b = await addAndJoin(a, 'owner');
    await call(postActive, b.jar, { body: { organizationId: a.organizationId } });
    const ma = (await db().member.findFirstOrThrow({ where: { userId: a.id } })).id;
    const results = await Promise.all([
      call(patchMember, a.jar, { id: b.memberId, method: 'PATCH', body: { role: 'manager' } }),
      call(patchMember, b.jar, { id: ma, method: 'PATCH', body: { role: 'manager' } }),
    ]);
    // the second request waits for the first, is re-checked under the lock (no longer an owner) and is refused
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    expect(await db().member.count({ where: { organizationId: a.organizationId, role: 'owner' } })).toBe(1);
  });

  it('adds the same new address concurrently only once', async () => {
    const o = await owner();
    const email = uniqueEmail();
    const results = await Promise.all([add(o.jar, email), add(o.jar, email)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db().user.count({ where: { email } })).toBe(1);
  });

  /* ---------- Outbox dispatcher (ADR-0005), with a synthetic event type ---------- */

  const enqueueTest = async (organizationId: string) => {
    const id = uuidv7();
    await inTransaction((tx) =>
      enqueueEvent(tx, { type: 'TestEvent', organizationId, aggregate: { type: 'test', id }, payload: { id } }),
    );
    return id;
  };

  it('runs slow handlers outside the claim transaction (no transaction timeout)', async () => {
    const o = await owner();
    const id = await enqueueTest(o.organizationId);
    const slow = {
      // longer than Prisma's 5 s interactive-transaction timeout; other pending events finish immediately
      TestEvent: (event: { aggregateId: string }) =>
        new Promise<void>((resolve) => setTimeout(resolve, event.aggregateId === id ? 5_500 : 0)),
    };
    await dispatchOutbox(slow, { batchSize: 1000 });
    const event = await db().outboxEvent.findFirstOrThrow({ where: { aggregateId: id } });
    expect(event).toMatchObject({ status: 'PROCESSED', attempts: 1 });
  }, 20_000);

  it('retries a failing handler with backoff', async () => {
    const o = await owner();
    const id = await enqueueTest(o.organizationId);
    await dispatchOutbox({ TestEvent: async () => Promise.reject(new Error('SMTP down')) });
    const event = await db().outboxEvent.findFirstOrThrow({ where: { aggregateId: id } });
    expect(event).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Error' });
    expect(event.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 5_000);
  });
});
