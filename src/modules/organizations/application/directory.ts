import { Prisma } from '@/generated/prisma/client';
import { db, type TransactionClient } from '@/infrastructure/database/client';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { effectivePermissions, parseRoles, type Permission } from '../domain/permissions';
import { authorize, authorizeForKind } from './organization-context';

/**
 * Provider directory for agencies (ADR-0012, BR-PRT-02): every active provider is visible to every agency; there is no
 * partnership step in the MVP (owner decision 2026-12-09). Only public business details are exposed.
 */
export type ProviderSummary = {
  id: string;
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
};

const notFound = () => new AppError('NOT_FOUND', 'Organization not found.');

/** Active providers, by name (`availability:read`, agencies only). */
export async function listProviders(ctx: AuthenticatedContext): Promise<ProviderSummary[]> {
  await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  const rows = await db().organizationProfile.findMany({
    where: { kind: 'PROVIDER', status: 'ACTIVE' },
    select: { organizationId: true, contactEmail: true, contactPhone: true, organization: { select: { name: true } } },
    orderBy: { organization: { name: 'asc' } },
  });
  return rows.map((r) => ({
    id: r.organizationId,
    name: r.organization.name,
    contactEmail: r.contactEmail,
    contactPhone: r.contactPhone,
  }));
}

/**
 * An active provider, for callers that already authorized the agency. Inside a transaction the profile row is
 * share-locked, so a suspension (which updates the row) cannot interleave with a booking for this provider.
 */
export async function activeProvider(organizationId: string, tx?: TransactionClient): Promise<ProviderSummary> {
  const client = tx ?? db();
  if (tx) {
    await tx.$queryRaw(
      Prisma.sql`SELECT organization_id FROM organization_profile WHERE organization_id = ${organizationId} FOR SHARE`,
    );
  }
  const row = await client.organizationProfile.findUnique({
    where: { organizationId },
    select: {
      kind: true,
      status: true,
      contactEmail: true,
      contactPhone: true,
      organization: { select: { name: true } },
    },
  });
  if (!row || row.kind !== 'PROVIDER' || row.status !== 'ACTIVE') throw notFound();
  return {
    id: organizationId,
    name: row.organization.name,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
  };
}

export type AgencySummary = { id: string; name: string };

/**
 * Active agencies, by name, for providers (`activity:read`): every agency may book every provider (no partnerships,
 * ADR-0012), so a provider may set prices for any of them (FR-PRC-05). Names only.
 */
export async function listAgencies(ctx: AuthenticatedContext): Promise<AgencySummary[]> {
  await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  const rows = await db().organizationProfile.findMany({
    where: { kind: 'AGENCY', status: 'ACTIVE' },
    select: { organizationId: true, organization: { select: { name: true } } },
    orderBy: { organization: { name: 'asc' } },
  });
  return rows.map((r) => ({ id: r.organizationId, name: r.organization.name }));
}

/** Whether the organization is an active agency (for callers that already authorized the provider). */
export async function isActiveAgency(organizationId: string): Promise<boolean> {
  const row = await db().organizationProfile.findUnique({
    where: { organizationId },
    select: { kind: true, status: true },
  });
  return row?.kind === 'AGENCY' && row.status === 'ACTIVE';
}

/** Display names of organizations (for booking lists that span providers or agencies). */
export async function organizationNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db().organization.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

export type Recipient = { userId: string; email: string; name: string };

/**
 * Members of an active organization who hold a permission (e.g. who decides on booking requests), for notifications.
 * Suspended organizations get no mail. Only verified addresses (accounts are created verified, ADR-0012).
 */
export async function membersWithPermission(organizationId: string, permission: Permission): Promise<Recipient[]> {
  const organization = await db().organizationProfile.findUnique({
    where: { organizationId },
    select: { kind: true, status: true },
  });
  if (!organization || organization.status !== 'ACTIVE') return [];
  const rows = await db().member.findMany({
    where: { organizationId, user: { emailVerified: true } },
    select: { role: true, user: { select: { id: true, email: true, name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows
    .filter((r) => effectivePermissions(parseRoles(r.role), organization.kind).includes(permission))
    .map((r) => ({ userId: r.user.id, email: r.user.email, name: r.user.name }));
}

/**
 * Realtime channels (ADR-0010, S9) a signed-in user may subscribe to, given their active organization:
 * `private-org-{own id}` for their organization's booking changes; `private-availability-{providerId}` for a provider's
 * availability — the provider's own staff, and any agency (every agency sees every active provider, ADR-0012).
 */
export async function mayListenTo(ctx: AuthenticatedContext, channel: string): Promise<boolean> {
  const orgCtx = await authorize(ctx).catch(() => null);
  if (!orgCtx) return false;
  const own = orgCtx.organization.organizationId;
  if (channel === `private-org-${own}`) return true;
  const match = /^private-availability-([A-Za-z0-9_-]{1,64})$/.exec(channel);
  if (!match) return false;
  const providerId = match[1]!;
  if (orgCtx.organization.kind === 'PROVIDER') return providerId === own;
  return (await activeProvider(providerId).catch(() => null)) !== null;
}
