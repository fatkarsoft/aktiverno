import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  GET as adminGetOrganization,
  PATCH as adminPatchOrganization,
} from '@/app/api/v1/admin/organizations/[id]/route';
import { POST as adminNewLink } from '@/app/api/v1/admin/organizations/[id]/members/[memberId]/set-password-link/route';
import { GET as adminListOrganizations, POST as adminPostOrganization } from '@/app/api/v1/admin/organizations/route';
import { GET as getMe } from '@/app/api/v1/me/route';
import { POST as postActive } from '@/app/api/v1/me/active-organization/route';
import { GET as getOrganization, PATCH as patchOrganization } from '@/app/api/v1/organization/route';
import { GET as listOrganizations } from '@/app/api/v1/organizations/route';
import { db } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';
import { platformAdmin, setPassword, signIn, verifiedUser, type TestUser } from './api-client';
import { authRequest, BASE_URL, CookieJar, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/**
 * SPR-003 + ADR-0012: organizations created by the platform admin, active organization, permissions and tenant
 * isolation against the real database.
 */
type Handler = (request: Request, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;

const validOrganization = {
  name: 'Kapadokya Balon Turları',
  legalName: 'Kapadokya Balon Turizm A.Ş.',
  kind: 'PROVIDER',
};

describe('organizations', () => {
  let admin: TestUser;

  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
    admin = await platformAdmin();
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const call = (
    handler: Handler,
    jar: CookieJar,
    init: { method?: string; body?: unknown; origin?: string | null; params?: Record<string, string> } = {},
  ) => {
    const headers = new Headers({ cookie: jar.header() });
    if (init.origin !== null) headers.set('origin', init.origin ?? BASE_URL);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    return handler(
      new Request(`${BASE_URL}/api/v1/test`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
      { params: Promise.resolve(init.params ?? {}) },
    );
  };

  const create = (body: Record<string, unknown>, jar = admin.jar) =>
    call(adminPostOrganization, jar, { body: { ...validOrganization, ...body } });

  /** Admin creates an organization owned by an existing user (attached, no new link). */
  const createFor = async (owner: TestUser, body: Record<string, unknown> = {}) => {
    const response = await create({ owner: { name: 'Owner', email: owner.email }, ...body });
    expect(response.status).toBe(201);
    return (await response.json()) as { organizationId: string; slug: string };
  };

  it('creates an organization with a new owner account who sets a password and lands in it', async () => {
    const email = uniqueEmail();
    const response = await create({ owner: { name: 'Ayşe Yılmaz', email: email.toUpperCase() } });
    expect(response.status).toBe(201);
    const created = await response.json();
    expect(created).toMatchObject({
      slug: 'kapadokya-balon-turlari',
      kind: 'PROVIDER',
      owner: { email, created: true },
      setPasswordLink: { url: expect.stringMatching(/\/set-password\?token=/), expiresAt: expect.any(String) },
    });

    const member = await db().member.findFirstOrThrow({ where: { organizationId: created.organizationId } });
    expect(member).toMatchObject({ userId: created.owner.userId, role: 'owner' });
    const audit = await db().auditLog.findFirstOrThrow({ where: { organizationId: created.organizationId } });
    expect(audit).toMatchObject({ action: 'organization.created', actorUserId: admin.id, actorType: 'PLATFORM_ADMIN' });

    expect((await setPassword(created.setPasswordLink.url)).status).toBe(200);
    const jar = await signIn(email);
    const me = await (await call(getMe, jar)).json();
    expect(me.activeOrganizationId).toBe(created.organizationId);
    expect(me.permissions).toContain('activity:manage');
    expect(me.permissions).toContain('organization:update');
    const list = await (await call(listOrganizations, jar)).json();
    expect(list.data.map((o: { organizationId: string }) => o.organizationId)).toEqual([created.organizationId]);

    // a second organization with the same name gets a unique slug
    const second = await (await create({ owner: { name: 'B', email: uniqueEmail() } })).json();
    expect(second.slug).toBe('kapadokya-balon-turlari-2');
  });

  it('attaches an existing user without organization and refuses users who already have one', async () => {
    const user = await verifiedUser();
    const response = await create({ name: 'Ege Jeep', owner: { name: 'X', email: user.email } });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ owner: { userId: user.id, created: false }, setPasswordLink: null });

    const again = await create({ name: 'Second', owner: { name: 'X', email: user.email } });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ reason: 'USER_HAS_ORGANIZATION' });
    expect(await db().organization.count({ where: { name: 'Second' } })).toBe(0); // rolled back

    const refused = await create({ name: 'Admin Org', owner: { name: 'A', email: admin.email } });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'PLATFORM_ADMIN_ACCOUNT' });
  });

  it('rejects invalid input with field errors', async () => {
    const response = await create({ kind: 'OPERATOR', contactEmail: 'not-an-email', owner: { name: '', email: 'x' } });
    expect(response.status).toBe(422);
    const problem = await response.json();
    expect(problem.errors.map((e: { pointer: string }) => e.pointer).sort()).toEqual([
      '/contactEmail',
      '/kind',
      '/owner/email',
      '/owner/name',
    ]);
    const unknownKey = await create({ owner: { name: 'A', email: uniqueEmail() }, capabilities: ['OPERATOR'] });
    expect(unknownKey.status).toBe(422);
  });

  it('is only for platform admins, signed in, same-origin', async () => {
    const body = { owner: { name: 'A', email: uniqueEmail() } };
    expect((await create(body, new CookieJar())).status).toBe(401);
    const user = await verifiedUser();
    expect((await create(body, user.jar)).status).toBe(404);
    expect((await call(adminListOrganizations, user.jar)).status).toBe(404);
    const crossSite = await call(adminPostOrganization, admin.jar, {
      body: { ...validOrganization, ...body },
      origin: 'https://evil.example',
    });
    expect(crossSite.status).toBe(403);
    // the removed self-service creation is gone, and so is public sign-up
    expect(
      (
        await authRequest('/api/auth/sign-up/email', {
          body: { name: 'A', email: uniqueEmail(), password: 'x'.repeat(12) },
        })
      ).status,
    ).toBe(400);
  });

  it('isolates tenants: another organization cannot be activated, read or changed', async () => {
    const alice = await verifiedUser();
    const bob = await verifiedUser();
    const aliceOrg = await createFor(alice);
    const bobOrg = await createFor(bob, { name: 'Bob Travel', kind: 'AGENCY' });

    const switchToAlice = await call(postActive, bob.jar, { body: { organizationId: aliceOrg.organizationId } });
    expect(switchToAlice.status).toBe(404);

    // even if the session row points at a foreign organization, requests act on Bob's own organization
    await db().session.updateMany({
      where: { userId: bob.id },
      data: { activeOrganizationId: aliceOrg.organizationId },
    });
    const read = await (await call(getOrganization, bob.jar)).json();
    expect(read.organization.id).toBe(bobOrg.organizationId);
    const patch = await call(patchOrganization, bob.jar, { method: 'PATCH', body: { name: 'Hijacked' } });
    expect(patch.status).toBe(200);
    expect((await db().organization.findUniqueOrThrow({ where: { id: aliceOrg.organizationId } })).name).toBe(
      validOrganization.name,
    );

    // the Better Auth organization endpoints are closed over HTTP
    const pluginCall = await authRequest('/api/auth/organization/set-active', {
      body: { organizationId: aliceOrg.organizationId },
      jar: bob.jar,
    });
    expect(pluginCall.status).toBe(404);
    expect((await authRequest('/api/auth/organization/list', { jar: bob.jar })).status).toBe(404);
  });

  it('switches between own organizations (the model stays multi-organization)', async () => {
    const owner = await verifiedUser();
    const first = await createFor(owner);
    const second = await (await create({ name: 'Second', owner: { name: 'B', email: uniqueEmail() } })).json();
    await db().member.create({
      data: { id: uuidv7(), organizationId: second.organizationId, userId: owner.id, role: 'manager' },
    });
    for (const target of [second, first]) {
      const response = await call(postActive, owner.jar, { body: { organizationId: target.organizationId } });
      expect(response.status).toBe(204);
      expect((await (await call(getMe, owner.jar)).json()).activeOrganizationId).toBe(target.organizationId);
    }
  });

  it('enforces permissions: staff can read but not update; updates are audited with a diff', async () => {
    const owner = await verifiedUser();
    const staff = await verifiedUser();
    const org = await createFor(owner);
    await db().member.create({
      data: { id: uuidv7(), organizationId: org.organizationId, userId: staff.id, role: 'reservationStaff' },
    });

    const read = await (await call(getOrganization, staff.jar)).json();
    expect(read.membership.roles).toEqual(['reservationStaff']);
    expect(read.membership.permissions).not.toContain('organization:update');
    expect((await call(patchOrganization, staff.jar, { method: 'PATCH', body: { name: 'Nope' } })).status).toBe(403);

    const updated = await call(patchOrganization, owner.jar, {
      method: 'PATCH',
      body: { name: 'Kapadokya Balloons', contactPhone: '+90 384 000 00 00' },
    });
    expect(updated.status).toBe(200);
    expect((await updated.json()).organization).toMatchObject({
      name: 'Kapadokya Balloons',
      kind: 'PROVIDER',
      contactPhone: '+90 384 000 00 00',
    });
    const audit = await db().auditLog.findFirstOrThrow({
      where: { organizationId: org.organizationId, action: 'organization.updated' },
    });
    expect(audit.changes).toEqual({
      name: { from: validOrganization.name, to: 'Kapadokya Balloons' },
      contactPhone: { from: null, to: '+90 384 000 00 00' },
    });
    // the kind is fixed at creation
    expect((await call(patchOrganization, owner.jar, { method: 'PATCH', body: { kind: 'AGENCY' } })).status).toBe(422);
  });

  it('drops provider-only permissions for agencies; the admin suspends and reactivates', async () => {
    const owner = await verifiedUser();
    const org = await createFor(owner, { kind: 'AGENCY' });
    const me = await (await call(getMe, owner.jar)).json();
    expect(me.permissions).toContain('booking:create');
    expect(me.permissions).not.toContain('activity:manage');

    const params = { id: org.organizationId };
    expect(
      (await call(adminPatchOrganization, owner.jar, { method: 'PATCH', body: { status: 'SUSPENDED' }, params }))
        .status,
    ).toBe(404);
    const suspended = await call(adminPatchOrganization, admin.jar, {
      method: 'PATCH',
      body: { status: 'SUSPENDED' },
      params,
    });
    expect(suspended.status).toBe(200);
    expect(await suspended.json()).toMatchObject({ status: 'SUSPENDED' });
    const blocked = await call(getOrganization, owner.jar);
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ reason: 'ORGANIZATION_SUSPENDED' });

    await call(adminPatchOrganization, admin.jar, { method: 'PATCH', body: { status: 'ACTIVE' }, params });
    expect((await call(getOrganization, owner.jar)).status).toBe(200);
    const actions = (
      await db().auditLog.findMany({ where: { organizationId: org.organizationId }, orderBy: { occurredAt: 'asc' } })
    ).map((a) => a.action);
    expect(actions).toEqual(['organization.created', 'organization.suspended', 'organization.reactivated']);

    const list = (await (await call(adminListOrganizations, admin.jar)).json()).data as { organizationId: string }[];
    expect(list.some((o) => o.organizationId === org.organizationId)).toBe(true);
    // admin reads of tenant data are audited too (FR-ADM-04)
    await call(adminGetOrganization, admin.jar, { params });
    const reads = await db().auditLog.findMany({
      where: { actorUserId: admin.id, action: { in: ['platform.organizations_listed', 'organization.viewed'] } },
      orderBy: { occurredAt: 'desc' },
      take: 2,
    });
    expect(reads.map((r) => [r.action, r.actorType, r.organizationId])).toEqual([
      ['organization.viewed', 'PLATFORM_ADMIN', org.organizationId],
      ['platform.organizations_listed', 'PLATFORM_ADMIN', null],
    ]);
  });

  it('issues new set-password links only while a member has no password', async () => {
    const created = await (await create({ name: 'Link Tours', owner: { name: 'Lale', email: uniqueEmail() } })).json();
    const detail = await (
      await call(adminGetOrganization, admin.jar, { params: { id: created.organizationId } })
    ).json();
    expect(detail.members).toEqual([expect.objectContaining({ role: 'owner', passwordSet: false })]);
    const params = { id: created.organizationId, memberId: detail.members[0].memberId };
    const renewed = await call(adminNewLink, admin.jar, { method: 'POST', params });
    expect(renewed.status).toBe(201);
    const link = await renewed.json();
    expect((await setPassword(created.setPasswordLink.url)).status).toBe(400); // the old link was replaced
    expect((await setPassword(link.url)).status).toBe(200);
    const again = await call(adminNewLink, admin.jar, { method: 'POST', params });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ reason: 'PASSWORD_ALREADY_SET' });
    const after = await (
      await call(adminGetOrganization, admin.jar, { params: { id: created.organizationId } })
    ).json();
    expect(after.members[0].passwordSet).toBe(true);
  });

  it('gives concurrent creates with the same name distinct slugs', async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => create({ name: 'Race Tours', owner: { name: 'R', email: uniqueEmail() } })),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const slugs = await Promise.all(responses.map(async (r) => (await r.json()).slug));
    expect(new Set(slugs).size).toBe(5);
  });

  it('refuses a write bound to an organization that is no longer active (another tab switched)', async () => {
    const owner = await verifiedUser();
    const first = await createFor(owner);
    const second = await (await create({ name: 'Second Org', owner: { name: 'B', email: uniqueEmail() } })).json();
    await db().member.create({
      data: { id: uuidv7(), organizationId: second.organizationId, userId: owner.id, role: 'owner' },
    });
    await call(postActive, owner.jar, { body: { organizationId: second.organizationId } });
    const headers = new Headers({
      cookie: owner.jar.header(),
      origin: BASE_URL,
      'content-type': 'application/json',
      'x-organization-id': first.organizationId,
    });
    const patch = () =>
      patchOrganization(
        new Request(`${BASE_URL}/api/v1/organization`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ name: 'Renamed' }),
        }),
      );
    const stale = await patch();
    expect(stale.status).toBe(412);
    expect(await stale.json()).toMatchObject({ reason: 'ORGANIZATION_CHANGED' });
    expect((await db().organization.findUniqueOrThrow({ where: { id: second.organizationId } })).name).toBe(
      'Second Org',
    );
    headers.set('x-organization-id', second.organizationId);
    expect((await patch()).status).toBe(200);
  });

  it('says when the user has no organization', async () => {
    const loner = await verifiedUser();
    const response = await call(getOrganization, loner.jar);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'NO_ORGANIZATION' });
    expect((await (await call(getMe, loner.jar)).json()).memberships).toEqual([]);
  });
});
