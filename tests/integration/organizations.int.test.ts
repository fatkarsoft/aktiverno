import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getMe } from '@/app/api/v1/me/route';
import { POST as postActive } from '@/app/api/v1/me/active-organization/route';
import { GET as getOrganization, PATCH as patchOrganization } from '@/app/api/v1/organization/route';
import { GET as listOrganizations, POST as postOrganization } from '@/app/api/v1/organizations/route';
import { db } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';
import { authRequest, BASE_URL, CookieJar, linkFrom, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-003: organizations, active organization, permissions and tenant isolation against the real database. */
type Handler = (request: Request) => Promise<Response>;

const validOrganization = {
  name: 'Kapadokya Balon Turları',
  legalName: 'Kapadokya Balon Turizm A.Ş.',
  kind: 'PROVIDER',
};

describe('organizations', () => {
  let outbox: Awaited<ReturnType<typeof useTestAuth>>;
  const password = 'correct-horse-battery';

  beforeAll(async () => {
    outbox = await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  async function user() {
    const email = uniqueEmail();
    const jar = new CookieJar();
    await authRequest('/api/auth/sign-up/email', { body: { name: 'Test User', email, password } });
    await authRequest(linkFrom(outbox.findLast((m) => m.to === email)), { jar });
    const { id } = await db().user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    return { id, email, jar };
  }

  const call = (
    handler: Handler,
    path: string,
    jar: CookieJar,
    init: { method?: string; body?: unknown; origin?: string | null } = {},
  ) => {
    const headers = new Headers({ cookie: jar.header() });
    if (init.origin !== null) headers.set('origin', init.origin ?? BASE_URL);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    return handler(
      new Request(`${BASE_URL}${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      }),
    );
  };

  const create = (jar: CookieJar, body: unknown = validOrganization) =>
    call(postOrganization, '/api/v1/organizations', jar, { body });

  it('creates an organization with the caller as owner, a profile, an audit entry, and makes it active', async () => {
    const owner = await user();
    const response = await create(owner.jar);
    expect(response.status).toBe(201);
    const created = await response.json();
    expect(created).toMatchObject({
      name: validOrganization.name,
      slug: 'kapadokya-balon-turlari',
      roles: ['owner'],
      kind: 'PROVIDER',
    });

    const member = await db().member.findFirstOrThrow({ where: { organizationId: created.organizationId } });
    expect(member).toMatchObject({ userId: owner.id, role: 'owner' });
    const audit = await db().auditLog.findFirstOrThrow({ where: { organizationId: created.organizationId } });
    expect(audit).toMatchObject({ action: 'organization.created', actorUserId: owner.id, actorType: 'USER' });

    const me = await (await call(getMe, '/api/v1/me', owner.jar)).json();
    expect(me.activeOrganizationId).toBe(created.organizationId);
    expect(me.permissions).toContain('activity:manage');
    expect(me.permissions).toContain('organization:update');

    // a second organization with the same name gets a unique slug
    const second = await (await create(owner.jar)).json();
    expect(second.slug).toBe('kapadokya-balon-turlari-2');
    const list = await (await call(listOrganizations, '/api/v1/organizations', owner.jar)).json();
    expect(list.data.map((o: { organizationId: string }) => o.organizationId)).toEqual([
      created.organizationId,
      second.organizationId,
    ]);
  });

  it('rejects invalid input with field errors', async () => {
    const owner = await user();
    const response = await create(owner.jar, {
      ...validOrganization,
      kind: 'OPERATOR',
      contactEmail: 'not-an-email',
    });
    expect(response.status).toBe(422);
    const problem = await response.json();
    expect(problem.errors.map((e: { pointer: string }) => e.pointer).sort()).toEqual(['/contactEmail', '/kind']);
    expect(await create(owner.jar, { ...validOrganization, ownerId: 'x' })).toHaveProperty('status', 422); // unknown keys
  });

  it('requires a session and a same-origin request for writes', async () => {
    expect((await create(new CookieJar())).status).toBe(401);
    const owner = await user();
    const crossSite = await call(postOrganization, '/api/v1/organizations', owner.jar, {
      body: validOrganization,
      origin: 'https://evil.example',
    });
    expect(crossSite.status).toBe(403);
    const noOrigin = await call(postOrganization, '/api/v1/organizations', owner.jar, {
      body: validOrganization,
      origin: null,
    });
    expect(noOrigin.status).toBe(403);
  });

  it('isolates tenants: another organization cannot be activated, read or changed', async () => {
    const alice = await user();
    const bob = await user();
    const aliceOrg = await (await create(alice.jar)).json();
    const bobOrg = await (await create(bob.jar, { ...validOrganization, name: 'Bob Travel', kind: 'AGENCY' })).json();

    const switchToAlice = await call(postActive, '/api/v1/me/active-organization', bob.jar, {
      body: { organizationId: aliceOrg.organizationId },
    });
    expect(switchToAlice.status).toBe(404);

    // even if the session row points at a foreign organization, requests act on Bob's own organization
    await db().session.updateMany({
      where: { userId: bob.id },
      data: { activeOrganizationId: aliceOrg.organizationId },
    });
    const read = await (await call(getOrganization, '/api/v1/organization', bob.jar)).json();
    expect(read.organization.id).toBe(bobOrg.organizationId);
    const patch = await call(patchOrganization, '/api/v1/organization', bob.jar, {
      method: 'PATCH',
      body: { name: 'Hijacked' },
    });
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
    const pluginList = await authRequest('/api/auth/organization/list', { jar: bob.jar });
    expect(pluginList.status).toBe(404);
  });

  it('switches between own organizations', async () => {
    const owner = await user();
    const first = await (await create(owner.jar)).json();
    await create(owner.jar, { ...validOrganization, name: 'Second' });
    const response = await call(postActive, '/api/v1/me/active-organization', owner.jar, {
      body: { organizationId: first.organizationId },
    });
    expect(response.status).toBe(204);
    expect((await (await call(getMe, '/api/v1/me', owner.jar)).json()).activeOrganizationId).toBe(first.organizationId);
  });

  it('enforces permissions: staff can read but not update; updates are audited with a diff', async () => {
    const owner = await user();
    const staff = await user();
    const org = await (await create(owner.jar)).json();
    await db().member.create({
      data: { id: uuidv7(), organizationId: org.organizationId, userId: staff.id, role: 'reservationStaff' },
    });
    await call(postActive, '/api/v1/me/active-organization', staff.jar, {
      body: { organizationId: org.organizationId },
    });

    const read = await (await call(getOrganization, '/api/v1/organization', staff.jar)).json();
    expect(read.membership.roles).toEqual(['reservationStaff']);
    expect(read.membership.permissions).not.toContain('organization:update');
    const denied = await call(patchOrganization, '/api/v1/organization', staff.jar, {
      method: 'PATCH',
      body: { name: 'Nope' },
    });
    expect(denied.status).toBe(403);

    const updated = await call(patchOrganization, '/api/v1/organization', owner.jar, {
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
    const kindChange = await call(patchOrganization, '/api/v1/organization', owner.jar, {
      method: 'PATCH',
      body: { kind: 'AGENCY' },
    });
    expect(kindChange.status).toBe(422);
  });

  it('drops provider-only permissions for agencies and blocks suspended organizations', async () => {
    const owner = await user();
    const org = await (await create(owner.jar, { ...validOrganization, kind: 'AGENCY' })).json();
    const me = await (await call(getMe, '/api/v1/me', owner.jar)).json();
    expect(me.permissions).toContain('booking:create');
    expect(me.permissions).not.toContain('activity:manage');

    await db().organizationProfile.update({
      where: { organizationId: org.organizationId },
      data: { status: 'SUSPENDED' },
    });
    const blocked = await call(getOrganization, '/api/v1/organization', owner.jar);
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ reason: 'ORGANIZATION_SUSPENDED' });
  });

  it('gives concurrent creates with the same name distinct slugs', async () => {
    const owner = await user();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => create(owner.jar, { ...validOrganization, name: 'Race Tours' })),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const slugs = await Promise.all(responses.map(async (r) => (await r.json()).slug));
    expect(new Set(slugs).size).toBe(5);
  });

  it('refuses a write bound to an organization that is no longer active (another tab switched)', async () => {
    const owner = await user();
    const first = await (await create(owner.jar)).json();
    const second = await (await create(owner.jar, { ...validOrganization, name: 'Second Org' })).json(); // now active
    const headers = new Headers({
      cookie: owner.jar.header(),
      origin: BASE_URL,
      'content-type': 'application/json',
      'x-organization-id': first.organizationId,
    });
    const stale = await patchOrganization(
      new Request(`${BASE_URL}/api/v1/organization`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'Renamed' }),
      }),
    );
    expect(stale.status).toBe(412);
    expect(await stale.json()).toMatchObject({ reason: 'ORGANIZATION_CHANGED' });
    expect((await db().organization.findUniqueOrThrow({ where: { id: second.organizationId } })).name).toBe(
      'Second Org',
    );
    headers.set('x-organization-id', second.organizationId);
    const current = await patchOrganization(
      new Request(`${BASE_URL}/api/v1/organization`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'Renamed' }),
      }),
    );
    expect(current.status).toBe(200);
  });

  it('says when the user has no organization yet', async () => {
    const loner = await user();
    const response = await call(getOrganization, '/api/v1/organization', loner.jar);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'NO_ORGANIZATION' });
    expect((await (await call(getMe, '/api/v1/me', loner.jar)).json()).memberships).toEqual([]);
  });
});
