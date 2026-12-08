import { Prisma } from '@/generated/prisma/client';
import { auth } from '@/infrastructure/authentication/auth';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import type { OrganizationKind } from '../domain/permissions';
import { authorize, listMemberships } from './organization-context';
import type { UpdateOrganizationInput } from './organization-input';

export const clientInfo = (ctx: AuthenticatedContext) => ({
  ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  userAgent: ctx.headers.get('user-agent'),
});

/** Switch the session's active organization. Organizations the user is not a member of are reported as not found. */
export async function setActiveOrganization(ctx: AuthenticatedContext, organizationId: string): Promise<void> {
  const memberships = await listMemberships(ctx.user.id);
  if (!memberships.some((m) => m.organizationId === organizationId)) {
    throw new AppError('NOT_FOUND', 'Organization not found.');
  }
  await auth().api.setActiveOrganization({ headers: ctx.headers, body: { organizationId } });
}

export type OrganizationProfileView = {
  id: string;
  name: string;
  slug: string;
  legalName: string;
  kind: OrganizationKind;
  status: 'ACTIVE' | 'SUSPENDED';
  taxNumber: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};

export async function loadProfile(organizationId: string, client: Pick<TransactionClient, 'organization'> = db()) {
  const row = await client.organization.findUnique({ where: { id: organizationId }, include: { profile: true } });
  if (!row?.profile) throw new AppError('NOT_FOUND', 'Organization not found.');
  const p = row.profile;
  const view: OrganizationProfileView = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    legalName: p.legalName,
    kind: p.kind,
    status: p.status,
    taxNumber: p.taxNumber,
    contactEmail: p.contactEmail,
    contactPhone: p.contactPhone,
  };
  return view;
}

/** Active organization profile with the caller's role(s) and effective permissions. Any member may read it. */
export async function getActiveOrganization(ctx: AuthenticatedContext) {
  const orgCtx = await authorize(ctx);
  return {
    organization: await loadProfile(orgCtx.organization.organizationId),
    membership: { roles: orgCtx.organization.roles, permissions: orgCtx.permissions },
  };
}

/** FR-ORG-02/03: update the active organization's profile (`organization:update`, owners only). Audited with the diff. */
export async function updateActiveOrganization(ctx: AuthenticatedContext, input: UpdateOrganizationInput) {
  const orgCtx = await authorize(ctx, 'organization:update');
  const organizationId = orgCtx.organization.organizationId;
  return inTransaction(async (tx) => {
    // Serialize concurrent updates so each audit diff compares against the state it actually changed.
    await tx.$queryRaw(
      Prisma.sql`SELECT organization_id FROM organization_profile WHERE organization_id = ${organizationId} FOR UPDATE`,
    );
    const before = await loadProfile(organizationId, tx);
    const { name, ...profile } = input;
    if (name !== undefined) await tx.organization.update({ where: { id: organizationId }, data: { name } });
    if (Object.keys(profile).length > 0) {
      await tx.organizationProfile.update({ where: { organizationId }, data: profile });
    }
    const after = await loadProfile(organizationId, tx);
    const changes = Object.fromEntries(
      (Object.keys(input) as (keyof OrganizationProfileView)[])
        .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
        .map((key) => [key, { from: before[key], to: after[key] }]),
    );
    if (Object.keys(changes).length > 0) {
      await recordAudit(tx, {
        actor: { type: 'USER', userId: ctx.user.id },
        organizationId,
        action: 'organization.updated',
        target: { type: 'organization', id: organizationId },
        changes,
        requestId: ctx.requestId,
        ...clientInfo(ctx),
      });
    }
    return after;
  });
}
