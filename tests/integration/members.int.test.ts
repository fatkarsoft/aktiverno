import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getMe } from '@/app/api/v1/me/route';
import { POST as postActive } from '@/app/api/v1/me/active-organization/route';
import { GET as listMine } from '@/app/api/v1/me/invitations/route';
import { GET as getMine } from '@/app/api/v1/me/invitations/[id]/route';
import { POST as acceptInvitation } from '@/app/api/v1/me/invitations/[id]/accept/route';
import { POST as declineInvitation } from '@/app/api/v1/me/invitations/[id]/decline/route';
import { GET as listInvitations, POST as postInvitation } from '@/app/api/v1/invitations/route';
import { DELETE as deleteInvitation } from '@/app/api/v1/invitations/[id]/route';
import { GET as listMembers } from '@/app/api/v1/members/route';
import { DELETE as deleteMember, PATCH as patchMember } from '@/app/api/v1/members/[id]/route';
import { POST as postOrganization } from '@/app/api/v1/organizations/route';
import { db } from '@/infrastructure/database/client';
import { dispatchOutbox } from '@/infrastructure/outbox/outbox';
import { outboxHandlers } from '@/worker/handlers';
import { authRequest, BASE_URL, CookieJar, linkFrom, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-003-T007/T008: members, invitations (outbox + worker email) and the last-owner rule against the real database. */
type Handler = (request: Request, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;

describe('members and invitations', () => {
  let outbox: Awaited<ReturnType<typeof useTestAuth>>;
  const password = 'correct-horse-battery';

  beforeAll(async () => {
    outbox = await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  async function user(name = 'Test User') {
    const email = uniqueEmail();
    const jar = new CookieJar();
    await authRequest('/api/auth/sign-up/email', { body: { name, email, password } });
    await authRequest(linkFrom(outbox.findLast((m) => m.to === email)), { jar });
    const { id } = await db().user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    return { id, email, jar };
  }

  const call = (
    handler: Handler,
    path: string,
    jar: CookieJar,
    init: { method?: string; body?: unknown; id?: string } = {},
  ) => {
    const headers = new Headers({ cookie: jar.header(), origin: BASE_URL });
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    return handler(
      new Request(`${BASE_URL}${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      { params: Promise.resolve<Record<string, string>>(init.id ? { id: init.id } : {}) },
    );
  };

  async function organizationOf(owner: { jar: CookieJar }, name = 'Antalya ATV Tours') {
    const response = await call(postOrganization, '/api/v1/organizations', owner.jar, {
      body: {
        name,
        legalName: `${name} Ltd.`,
        capabilities: ['OPERATOR'],
        country: 'TR',
        timeZone: 'Europe/Istanbul',
        defaultCurrency: 'EUR',
        defaultLocale: 'en',
      },
    });
    return (await response.json()) as { organizationId: string };
  }

  const invite = (jar: CookieJar, email: string, role = 'reservationStaff') =>
    call(postInvitation, '/api/v1/invitations', jar, { body: { email, role } });

  it('invites by email through the outbox, and the invitee accepts and becomes a member', async () => {
    const owner = await user('Olivia Owner');
    const org = await organizationOf(owner);
    const invitee = await user('Ivan Invitee');

    const response = await invite(owner.jar, invitee.email.toUpperCase());
    expect(response.status).toBe(201);
    const { invitationId } = await response.json();

    // the email is sent by the worker, not by the request
    expect(outbox.some((m) => m.to === invitee.email && m.subject.includes('invited'))).toBe(false);
    expect(await dispatchOutbox(outboxHandlers)).toMatchObject({ processed: expect.any(Number), failed: 0 });
    const email = outbox.findLast((m) => m.to === invitee.email);
    expect(email?.subject).toBe('Aktiverno — Antalya ATV Tours invited you to their team');
    expect(linkFrom(email)).toBe(`${BASE_URL}/invitations/${invitationId}`);
    expect(email?.text).toContain('Olivia Owner');

    const listed = await (await call(listInvitations, '/api/v1/invitations', owner.jar)).json();
    expect(listed.data).toEqual([
      expect.objectContaining({ invitationId, email: invitee.email, role: 'reservationStaff' }),
    ]);
    const mine = await (await call(listMine, '/api/v1/me/invitations', invitee.jar)).json();
    expect(mine.data).toEqual([
      expect.objectContaining({ invitationId, organizationName: 'Antalya ATV Tours', inviterName: 'Olivia Owner' }),
    ]);

    // someone else cannot see or accept it
    const stranger = await user();
    expect(
      (await call(getMine, `/api/v1/me/invitations/${invitationId}`, stranger.jar, { id: invitationId })).status,
    ).toBe(404);
    expect((await call(acceptInvitation, '/x', stranger.jar, { id: invitationId, body: {} })).status).toBe(404);

    const accepted = await call(acceptInvitation, '/x', invitee.jar, { id: invitationId, body: {} });
    expect(accepted.status).toBe(200);
    const me = await (await call(getMe, '/api/v1/me', invitee.jar)).json();
    expect(me.activeOrganizationId).toBe(org.organizationId);
    expect(me.memberships[0]).toMatchObject({ roles: ['reservationStaff'] });
    expect((await call(acceptInvitation, '/x', invitee.jar, { id: invitationId, body: {} })).status).toBe(404); // single use

    const members = await (await call(listMembers, '/api/v1/members', owner.jar)).json();
    expect(members.data.map((m: { name: string; role: string }) => [m.name, m.role])).toEqual([
      ['Olivia Owner', 'owner'],
      ['Ivan Invitee', 'reservationStaff'],
    ]);
    const actions = (
      await db().auditLog.findMany({ where: { organizationId: org.organizationId }, orderBy: { occurredAt: 'asc' } })
    ).map((a) => a.action);
    expect(actions).toEqual(['organization.created', 'member.invited', 'member.joined']);
  });

  it('rejects duplicate members, replaces re-invitations, cancels and declines', async () => {
    const owner = await user();
    await organizationOf(owner);
    expect((await invite(owner.jar, owner.email)).status).toBe(409);

    const invitee = await user();
    const first = (await (await invite(owner.jar, invitee.email)).json()).invitationId;
    const second = (await (await invite(owner.jar, invitee.email, 'salesStaff')).json()).invitationId;
    const pending = (await (await call(listInvitations, '/api/v1/invitations', owner.jar)).json()).data;
    expect(pending.map((i: { invitationId: string }) => i.invitationId)).toEqual([second]);
    expect((await call(acceptInvitation, '/x', invitee.jar, { id: first, body: {} })).status).toBe(404);

    expect((await call(deleteInvitation, '/x', owner.jar, { id: second, method: 'DELETE' })).status).toBe(204);
    expect((await call(acceptInvitation, '/x', invitee.jar, { id: second, body: {} })).status).toBe(404);

    const third = (await (await invite(owner.jar, invitee.email)).json()).invitationId;
    expect((await call(declineInvitation, '/x', invitee.jar, { id: third, body: {} })).status).toBe(200);
    expect((await (await call(getMe, '/api/v1/me', invitee.jar)).json()).memberships).toEqual([]);
    // a cancelled invitation is skipped by the worker (no email)
    const before = outbox.length;
    await dispatchOutbox(outboxHandlers);
    expect(outbox.slice(before).filter((m) => m.to === invitee.email)).toHaveLength(0);
  });

  it('enforces roles: staff cannot invite; managers cannot touch owners; the last owner stays', async () => {
    const owner = await user();
    const org = await organizationOf(owner);
    const manager = await user();
    const staff = await user();
    for (const [member, role] of [
      [manager, 'manager'],
      [staff, 'reservationStaff'],
    ] as const) {
      const id = (await (await invite(owner.jar, member.email, role)).json()).invitationId;
      await call(acceptInvitation, '/x', member.jar, { id, body: {} });
    }
    const members = (await (await call(listMembers, '/api/v1/members', owner.jar)).json()).data as {
      memberId: string;
      userId: string;
    }[];
    const memberIdOf = (u: { id: string }) => members.find((m) => m.userId === u.id)!.memberId;

    expect((await invite(staff.jar, uniqueEmail())).status).toBe(403);
    expect(
      (
        await call(patchMember, '/x', staff.jar, {
          id: memberIdOf(manager),
          method: 'PATCH',
          body: { role: 'salesStaff' },
        })
      ).status,
    ).toBe(403);

    const escalate = await invite(manager.jar, uniqueEmail(), 'owner');
    expect(escalate.status).toBe(403);
    expect(await escalate.json()).toMatchObject({ reason: 'OWNER_ROLE_RESERVED' });
    expect((await call(deleteMember, '/x', manager.jar, { id: memberIdOf(owner), method: 'DELETE' })).status).toBe(403);
    expect(
      (
        await call(patchMember, '/x', manager.jar, {
          id: memberIdOf(staff),
          method: 'PATCH',
          body: { role: 'operationsStaff' },
        })
      ).status,
    ).toBe(200);

    const demoteLast = await call(patchMember, '/x', owner.jar, {
      id: memberIdOf(owner),
      method: 'PATCH',
      body: { role: 'manager' },
    });
    expect(demoteLast.status).toBe(409);
    expect(await demoteLast.json()).toMatchObject({ reason: 'LAST_OWNER' });
    expect((await call(deleteMember, '/x', owner.jar, { id: memberIdOf(owner), method: 'DELETE' })).status).toBe(409);

    // promote the manager to owner, then the first owner may leave
    expect(
      (await call(patchMember, '/x', owner.jar, { id: memberIdOf(manager), method: 'PATCH', body: { role: 'owner' } }))
        .status,
    ).toBe(200);
    expect((await call(deleteMember, '/x', owner.jar, { id: memberIdOf(owner), method: 'DELETE' })).status).toBe(204);
    expect((await (await call(getMe, '/api/v1/me', owner.jar)).json()).memberships).toEqual([]);

    // staff may leave on their own; members of other organizations are invisible
    const outsider = await user();
    await organizationOf(outsider, 'Other Org');
    expect((await call(deleteMember, '/x', outsider.jar, { id: memberIdOf(staff), method: 'DELETE' })).status).toBe(
      404,
    );
    expect((await call(deleteMember, '/x', staff.jar, { id: memberIdOf(staff), method: 'DELETE' })).status).toBe(204);
    const remaining = await db().member.findMany({ where: { organizationId: org.organizationId } });
    expect(remaining.map((m) => m.userId)).toEqual([manager.id]);
  });

  it('keeps one owner when two owners demote each other concurrently', async () => {
    const a = await user();
    const org = await organizationOf(a);
    const b = await user();
    const id = (await (await invite(a.jar, b.email, 'owner')).json()).invitationId;
    await call(acceptInvitation, '/x', b.jar, { id, body: {} });
    await call(postActive, '/api/v1/me/active-organization', b.jar, { body: { organizationId: org.organizationId } });
    const members = (await (await call(listMembers, '/api/v1/members', a.jar)).json()).data as {
      memberId: string;
      userId: string;
    }[];
    const [ma, mb] = [a, b].map((u) => members.find((m) => m.userId === u.id)!.memberId);
    const results = await Promise.all([
      call(patchMember, '/x', a.jar, { id: mb!, method: 'PATCH', body: { role: 'manager' } }),
      call(patchMember, '/x', b.jar, { id: ma!, method: 'PATCH', body: { role: 'manager' } }),
    ]);
    // the second request waits for the first, is re-checked under the lock (no longer an owner) and is refused
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const owners = await db().member.count({ where: { organizationId: org.organizationId, role: 'owner' } });
    expect(owners).toBe(1);
  });

  it('runs slow handlers outside the claim transaction (no transaction timeout)', async () => {
    const owner = await user();
    await organizationOf(owner);
    const { invitationId } = await (await invite(owner.jar, uniqueEmail())).json();
    const slow = {
      ...outboxHandlers,
      // longer than Prisma's 5 s interactive-transaction timeout; other pending events finish immediately
      MemberInvited: (event: { aggregateId: string }) =>
        new Promise<void>((resolve) => setTimeout(resolve, event.aggregateId === invitationId ? 5_500 : 0)),
    };
    await dispatchOutbox(slow, { batchSize: 1000 });
    const event = await db().outboxEvent.findFirstOrThrow({ where: { aggregateId: invitationId } });
    expect(event).toMatchObject({ status: 'PROCESSED', attempts: 1 });
  }, 20_000);

  it('retries a failing email delivery with backoff', async () => {
    const owner = await user();
    await organizationOf(owner);
    const { invitationId } = await (await invite(owner.jar, uniqueEmail())).json();
    const failing = { ...outboxHandlers, MemberInvited: async () => Promise.reject(new Error('SMTP down')) };
    await dispatchOutbox(failing);
    const event = await db().outboxEvent.findFirstOrThrow({ where: { aggregateId: invitationId } });
    expect(event).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Error' });
    expect(event.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 5_000);
  });
});
