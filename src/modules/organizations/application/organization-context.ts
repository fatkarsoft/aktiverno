import { db } from '@/infrastructure/database/client';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { effectivePermissions, parseRoles, type Capability, type Permission, type Role } from '../domain/permissions';
import { isCapability } from '../domain/organization';

/** Request header naming the organization the client expects to act on (precondition, see `authorize`). */
export const EXPECTED_ORGANIZATION_HEADER = 'x-organization-id';

export type Membership = {
  organizationId: string;
  name: string;
  slug: string;
  roles: Role[];
  capabilities: Capability[];
  status: 'ACTIVE' | 'SUSPENDED';
  /** IANA time zone for wall-clock input and display (AGENTS.md §5). */
  timeZone: string;
};

/** Authenticated context bound to a validated active organization (SECURITY.md §2, checks 1–4). */
export type OrganizationContext = AuthenticatedContext & {
  organization: Membership;
  permissions: Permission[];
};

/** The user's memberships, oldest first. Only organizations with a profile count (created through this module). */
export async function listMemberships(userId: string): Promise<Membership[]> {
  const rows = await db().member.findMany({
    where: { userId, organization: { profile: { isNot: null } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { role: true, organization: { select: { id: true, name: true, slug: true, profile: true } } },
  });
  return rows.map(({ role, organization }) => ({
    organizationId: organization.id,
    name: organization.name,
    slug: organization.slug,
    roles: parseRoles(role),
    capabilities: (organization.profile?.capabilities ?? []).filter(isCapability),
    status: organization.profile?.status ?? 'SUSPENDED',
    timeZone: organization.profile?.timeZone ?? 'UTC',
  }));
}

/**
 * Resolve the acting organization from the session: the stored active organization if the user is still a member,
 * otherwise their first membership. Null when the user belongs to no organization. Never reads a client-supplied ID.
 */
export async function resolveOrganizationContext(ctx: AuthenticatedContext): Promise<OrganizationContext | null> {
  const memberships = await listMemberships(ctx.user.id);
  const organization = memberships.find((m) => m.organizationId === ctx.sessionActiveOrganizationId) ?? memberships[0];
  if (!organization) return null;
  return {
    ...ctx,
    organization,
    permissions:
      organization.status === 'ACTIVE' ? effectivePermissions(organization.roles, organization.capabilities) : [],
  };
}

/**
 * Authorization gate for organization-scoped use cases: active organization present, membership valid, organization
 * not suspended, and (optionally) the permission granted by the member's roles and the organization's capabilities.
 */
export async function authorize(ctx: AuthenticatedContext, permission?: Permission): Promise<OrganizationContext> {
  const orgCtx = await resolveOrganizationContext(ctx);
  if (!orgCtx) {
    throw new AppError('FORBIDDEN', 'Create or join an organization first.', {
      extensions: { reason: 'NO_ORGANIZATION' },
    });
  }
  // Optional precondition from the UI: the organization the user was looking at. If another tab switched the session's
  // active organization meanwhile, refuse instead of acting on a different organization.
  const expected = ctx.headers.get(EXPECTED_ORGANIZATION_HEADER);
  if (expected && expected !== orgCtx.organization.organizationId) {
    throw new AppError('PRECONDITION_FAILED', 'The active organization has changed. Reload and try again.', {
      extensions: { reason: 'ORGANIZATION_CHANGED' },
    });
  }
  if (orgCtx.organization.status !== 'ACTIVE') {
    throw new AppError('FORBIDDEN', 'This organization is suspended.', {
      extensions: { reason: 'ORGANIZATION_SUSPENDED' },
    });
  }
  if (permission && !orgCtx.permissions.includes(permission)) {
    throw new AppError('FORBIDDEN', 'You do not have permission to do this.', { extensions: { permission } });
  }
  return orgCtx;
}

/** Capability gate (BR-ROL-02) for use cases that only exist for operators or partners, including reads. */
export function requireCapability(ctx: OrganizationContext, capability: Capability): void {
  if (!ctx.organization.capabilities.includes(capability)) {
    throw new AppError('FORBIDDEN', `This requires the ${capability} capability.`, {
      extensions: { reason: 'CAPABILITY_REQUIRED', capability },
    });
  }
}
