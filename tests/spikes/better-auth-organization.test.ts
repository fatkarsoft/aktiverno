import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { organization } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/organization/access';
import { describe, expect, it } from 'vitest';

/**
 * SPR-002-T001 spike: can Better Auth's organization plugin carry Aktiverno's permission model
 * (docs/BUSINESS_RULES.md §2, ADR-0008)? Uses the in-memory adapter; no production code depends on it.
 * Findings are recorded in ADR-0008.
 */
const statements = {
  ...defaultStatements,
  booking: ['create', 'read', 'update', 'cancel', 'complete'],
  activity: ['manage'],
  availability: ['read'],
  report: ['read'],
} as const;
const ac = createAccessControl(statements);

const roles = {
  owner: ac.newRole({
    organization: ['update', 'delete'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
    booking: ['create', 'read', 'update', 'cancel', 'complete'],
    activity: ['manage'],
    availability: ['read'],
    report: ['read'],
  }),
  reservationStaff: ac.newRole({
    booking: ['create', 'read', 'update', 'cancel', 'complete'],
    availability: ['read'],
  }),
  operationsStaff: ac.newRole({ booking: ['read', 'complete'], availability: ['read'] }),
};

function createSpikeAuth() {
  const db: Record<string, unknown[]> = Object.fromEntries(
    ['user', 'session', 'account', 'verification', 'organization', 'member', 'invitation'].map((model) => [model, []]),
  );
  return betterAuth({
    secret: 'spike-secret-0123456789abcdef0123456789abcdef',
    baseURL: 'http://localhost:3000',
    database: memoryAdapter(db),
    telemetry: { enabled: false },
    emailAndPassword: { enabled: true },
    plugins: [organization({ ac, roles, creatorRole: 'owner' })],
  });
}

async function signUp(auth: ReturnType<typeof createSpikeAuth>, email: string) {
  const result = await auth.api.signUpEmail({
    body: { name: email, email, password: 'spike-password-123' },
    returnHeaders: true,
  });
  const cookie = result.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { userId: result.response.user.id, headers: new Headers({ cookie }) };
}

describe('Better Auth organization plugin (spike)', () => {
  it('supports custom resources, custom roles, invitations and per-organization permission checks', async () => {
    const auth = createSpikeAuth();
    const owner = await signUp(auth, 'owner@example.com');
    const staff = await signUp(auth, 'staff@example.com');

    const org = await auth.api.createOrganization({
      headers: owner.headers,
      body: { name: 'Antalya ATV Tours', slug: 'antalya-atv' },
    });
    expect(org?.slug).toBe('antalya-atv');

    const invitation = await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: 'staff@example.com', role: 'reservationStaff', organizationId: org!.id },
    });
    await auth.api.acceptInvitation({ headers: staff.headers, body: { invitationId: invitation.id } });
    await auth.api.setActiveOrganization({ headers: staff.headers, body: { organizationId: org!.id } });

    const session = await auth.api.getSession({ headers: staff.headers });
    expect(session?.session.activeOrganizationId).toBe(org!.id);

    const can = async (headers: Headers, permissions: Record<string, string[]>) =>
      (await auth.api.hasPermission({ headers, body: { permissions } })).success;

    expect(await can(staff.headers, { booking: ['create', 'cancel'] })).toBe(true);
    expect(await can(staff.headers, { activity: ['manage'] })).toBe(false);
    expect(await can(staff.headers, { member: ['create'] })).toBe(false);
    expect(await can(owner.headers, { activity: ['manage'], member: ['create'] })).toBe(true);
  });

  it('does not let a member act on an organization they do not belong to', async () => {
    const auth = createSpikeAuth();
    const a = await signUp(auth, 'a@example.com');
    const b = await signUp(auth, 'b@example.com');
    const orgA = await auth.api.createOrganization({ headers: a.headers, body: { name: 'A', slug: 'org-a' } });
    await expect(
      auth.api.setActiveOrganization({ headers: b.headers, body: { organizationId: orgA!.id } }),
    ).rejects.toThrow();
    await expect(
      auth.api.hasPermission({
        headers: b.headers,
        body: { organizationId: orgA!.id, permissions: { booking: ['read'] } },
      }),
    ).rejects.toThrow();
  });
});
