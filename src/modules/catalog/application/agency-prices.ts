import { z } from 'zod';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, isActiveAgency, organizationNames, type OrganizationContext } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';

/**
 * Price definitions ("Fiyat Tanım", FR-PRC-05): a provider's default price per resource for an agency on an activity.
 * They only suggest the price when the provider confirms that agency's request; the provider can still change it there,
 * and nothing else reads them (owner request 2026-12-20).
 */
export type AgencyPriceView = {
  id: string;
  agencyId: string;
  agencyName: string;
  activityId: string;
  activityName: string;
  unitPriceMinor: number;
  currency: string;
  updatedAt: string;
};

/** Largest price per resource (10 million TL, as a booking total). */
const MAX_PRICE_MINOR = 1_000_000_000;

export const setAgencyPriceSchema = z
  .object({
    agencyId: z.string().trim().min(1).max(64),
    activityId: z.uuid(),
    unitPriceMinor: z.int().min(0).max(MAX_PRICE_MINOR),
  })
  .strict();

const audit = (
  tx: TransactionClient,
  ctx: OrganizationContext,
  action: string,
  id: string,
  changes: Record<string, unknown>,
) =>
  recordAudit(tx, {
    actor: { type: 'USER', userId: ctx.user.id },
    organizationId: ctx.organization.organizationId,
    action,
    target: { type: 'agency_price', id },
    changes,
    requestId: ctx.requestId,
    ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: ctx.headers.get('user-agent'),
  });

type PriceRow = {
  id: string;
  agencyOrganizationId: string;
  activityId: string;
  unitPriceMinor: number;
  currency: string;
  updatedAt: Date;
  activity: { name: string };
};

async function toViews(rows: PriceRow[]): Promise<AgencyPriceView[]> {
  const names = await organizationNames(rows.map((r) => r.agencyOrganizationId));
  return rows.map((r) => ({
    id: r.id,
    agencyId: r.agencyOrganizationId,
    agencyName: names.get(r.agencyOrganizationId) ?? '—',
    activityId: r.activityId,
    activityName: r.activity.name,
    unitPriceMinor: r.unitPriceMinor,
    currency: r.currency,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

const select = {
  id: true,
  agencyOrganizationId: true,
  activityId: true,
  unitPriceMinor: true,
  currency: true,
  updatedAt: true,
  activity: { select: { name: true } },
} as const;

/** The provider's price definitions, by agency then activity (`activity:read`: staff who confirm requests see them). */
export async function listAgencyPrices(ctx: AuthenticatedContext): Promise<AgencyPriceView[]> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  const rows = await db().agencyPrice.findMany({
    where: { organizationId: orgCtx.organization.organizationId },
    select,
  });
  const views = await toViews(rows);
  return views.sort(
    (a, b) => a.agencyName.localeCompare(b.agencyName, 'tr') || a.activityName.localeCompare(b.activityName, 'tr'),
  );
}

/** Set the price for an agency on an activity, replacing an earlier one (`pricing:manage`). */
export async function setAgencyPrice(
  ctx: AuthenticatedContext,
  input: z.infer<typeof setAgencyPriceSchema>,
): Promise<AgencyPriceView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'pricing:manage');
  const organizationId = orgCtx.organization.organizationId;
  const activity = await db().activity.findFirst({
    where: { id: input.activityId, organizationId, status: { not: 'ARCHIVED' } },
    select: { id: true },
  });
  if (!activity) throw new AppError('NOT_FOUND', 'Activity not found.');
  if (!(await isActiveAgency(input.agencyId))) throw new AppError('NOT_FOUND', 'Agency not found.');
  const row = await inTransaction(async (tx) => {
    const key = { organizationId, agencyOrganizationId: input.agencyId, activityId: input.activityId };
    const before = await tx.agencyPrice.findUnique({
      where: { organizationId_agencyOrganizationId_activityId: key },
      select: { unitPriceMinor: true },
    });
    const saved = await tx.agencyPrice.upsert({
      where: { organizationId_agencyOrganizationId_activityId: key },
      create: { id: uuidv7(), ...key, unitPriceMinor: input.unitPriceMinor },
      update: { unitPriceMinor: input.unitPriceMinor },
      select,
    });
    await audit(tx, orgCtx, 'agency_price.set', saved.id, {
      agencyId: input.agencyId,
      activityId: input.activityId,
      from: before?.unitPriceMinor ?? null,
      to: input.unitPriceMinor,
    });
    return saved;
  });
  return (await toViews([row]))[0]!;
}

/** Remove a price definition (`pricing:manage`); another provider's id is not found. */
export async function deleteAgencyPrice(ctx: AuthenticatedContext, id: string): Promise<void> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'pricing:manage');
  await inTransaction(async (tx) => {
    const row = await tx.agencyPrice.findFirst({
      where: { id, organizationId: orgCtx.organization.organizationId },
      select: { agencyOrganizationId: true, activityId: true, unitPriceMinor: true },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Price not found.');
    await tx.agencyPrice.delete({ where: { id } });
    await audit(tx, orgCtx, 'agency_price.deleted', id, {
      agencyId: row.agencyOrganizationId,
      activityId: row.activityId,
      from: row.unitPriceMinor,
    });
  });
}

/**
 * Defined prices per resource of one provider for agency × activity pairs, keyed `agencyId:activityId`. For callers
 * that already authorized the provider (the booking views it reads).
 */
export async function agencyUnitPrices(
  organizationId: string,
  pairs: readonly { agencyId: string; activityId: string }[],
): Promise<Map<string, number>> {
  if (pairs.length === 0) return new Map();
  const rows = await db().agencyPrice.findMany({
    where: {
      organizationId,
      OR: pairs.map((p) => ({ agencyOrganizationId: p.agencyId, activityId: p.activityId })),
    },
    select: { agencyOrganizationId: true, activityId: true, unitPriceMinor: true },
  });
  return new Map(rows.map((r) => [`${r.agencyOrganizationId}:${r.activityId}`, r.unitPriceMinor]));
}
