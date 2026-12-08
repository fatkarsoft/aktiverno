import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { CURRENCY } from '@/shared/locale';
import { missingDefaults, priceIssues, resolvePrice, type PriceRow } from '../domain/pricing';

/**
 * Base prices of an activity (FR-PRC-01/02, SPR-005-T003). Entered by the provider; one price table for every agency for
 * now (owner decision 2026-12-08). Replaced as a whole, under the activity row lock, and audited.
 */

/** A real calendar day `YYYY-MM-DD` (2027-02-30 is rejected, not rolled over to March). */
const date = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}, 'Expected a calendar date YYYY-MM-DD');
export const pricesSchema = z
  .object({
    prices: z
      .array(
        z
          .object({
            categoryCode: z.string().trim().min(1).max(20).nullable(),
            validFrom: date.nullable(),
            validTo: date.nullable(),
            /** Minor units (kuruş) of TRY. */
            amountMinor: z.number().int().min(0).max(100_000_000),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export type PriceTableView = {
  currency: string;
  prices: PriceRow[];
  /** Categories (null = per resource) without a default price: the activity cannot be priced for them yet. */
  missing: (string | null)[];
};

const toDate = (value: string) => new Date(`${value}T00:00:00Z`);
const fromDate = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

const order = (a: PriceRow, b: PriceRow) =>
  (a.validFrom ?? '').localeCompare(b.validFrom ?? '') || (a.categoryCode ?? '').localeCompare(b.categoryCode ?? '');

async function readTable(client: Pick<TransactionClient, 'activityPrice'>, organizationId: string, activityId: string) {
  const rows = await client.activityPrice.findMany({ where: { organizationId, activityId } });
  return rows
    .map((row) => ({
      categoryCode: row.categoryCode,
      validFrom: fromDate(row.validFrom),
      validTo: fromDate(row.validTo),
      amountMinor: row.amountMinor,
    }))
    .sort(order);
}

async function activityFacts(client: Pick<TransactionClient, 'activity'>, organizationId: string, activityId: string) {
  const activity = await client.activity.findFirst({
    where: { id: activityId, organizationId },
    select: { bookingUnit: true, participantCategories: { select: { code: true }, orderBy: { sortOrder: 'asc' } } },
  });
  if (!activity) throw new AppError('NOT_FOUND', 'Activity not found.');
  return { unit: activity.bookingUnit, codes: activity.participantCategories.map((c) => c.code) };
}

export async function getPrices(ctx: AuthenticatedContext, activityId: string): Promise<PriceTableView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  const organizationId = orgCtx.organization.organizationId;
  const facts = await activityFacts(db(), organizationId, activityId);
  const prices = await readTable(db(), organizationId, activityId);
  return { currency: CURRENCY, prices, missing: missingDefaults(prices, facts.unit, facts.codes) };
}

export async function replacePrices(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof pricesSchema>,
): Promise<PriceTableView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'pricing:manage');
  const organizationId = orgCtx.organization.organizationId;
  const rows = input.prices.map((p) => ({ ...p, categoryCode: p.categoryCode?.toUpperCase() ?? null }));
  return inTransaction(async (tx) => {
    // Serializes with activity edits and category replacement (prices follow category codes).
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const facts = await activityFacts(tx, organizationId, activityId);
    const issues = priceIssues(rows, facts.unit, facts.codes);
    if (issues.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'The price table is not valid.', {
        errors: issues.map((i) => ({ pointer: `/prices/${i.index}/${i.field}`, code: i.code })),
      });
    }
    const before = await readTable(tx, organizationId, activityId);
    await tx.activityPrice.deleteMany({ where: { organizationId, activityId } });
    await tx.activityPrice.createMany({
      data: rows.map((row) => ({
        id: uuidv7(),
        organizationId,
        activityId,
        categoryCode: row.categoryCode,
        validFrom: row.validFrom ? toDate(row.validFrom) : null,
        validTo: row.validTo ? toDate(row.validTo) : null,
        amountMinor: row.amountMinor,
        currency: CURRENCY,
      })),
    });
    const after = [...rows].sort(order);
    await recordAudit(tx, {
      actor: { type: 'USER', userId: ctx.user.id },
      organizationId,
      action: 'activity.prices_replaced',
      target: { type: 'activity', id: activityId },
      changes: { from: before, to: after },
      requestId: ctx.requestId,
      ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: ctx.headers.get('user-agent'),
    });
    return { currency: CURRENCY, prices: after, missing: missingDefaults(after, facts.unit, facts.codes) };
  });
}

/**
 * Price of one participant category (or one resource, `categoryCode` null) on a calendar day, for bookings (S6/S7).
 * Null when the provider has not priced it. Never trusts a client-supplied organization.
 */
/** The price table read inside the caller's transaction (bookings snapshot prices under the activity share lock). */
export async function priceTableInTx(tx: TransactionClient, organizationId: string, activityId: string) {
  return readTable(tx, organizationId, activityId);
}

export async function priceOn(
  organizationId: string,
  activityId: string,
  categoryCode: string | null,
  day: string,
): Promise<{ amountMinor: number; currency: string } | null> {
  const amount = resolvePrice(await readTable(db(), organizationId, activityId), categoryCode, day);
  return amount === null ? null : { amountMinor: amount, currency: CURRENCY };
}
