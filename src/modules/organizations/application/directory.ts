import { Prisma } from '@/generated/prisma/client';
import { db, type TransactionClient } from '@/infrastructure/database/client';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { authorizeForKind } from './organization-context';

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

/** Display names of organizations (for booking lists that span providers or agencies). */
export async function organizationNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db().organization.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}
