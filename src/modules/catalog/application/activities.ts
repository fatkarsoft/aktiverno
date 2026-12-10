import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type OrganizationContext, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import {
  MAX_DURATION_MINUTES,
  openingHoursValid,
  readinessIssues,
  type OpeningHours,
  type ReadinessIssue,
} from '../domain/activity';

/**
 * Activities and booking policy defaults (FR-CAT-01/02/05, ADR-0016, Q-05). Provider-only. An activity is booked by
 * resource count for `durationMinutes` at the start times its opening hours give; the pool it sells is kept by
 * `reservations`, which passes whether one is set (`hasPool`) wherever readiness is checked.
 */
/** Turkish-only texts (ADR-0012): required ones are non-empty, optional ones may be null. */
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable();
const minutes = (min: number, max: number) => z.number().int().min(min).max(max);
const openingHoursSchema = z
  .array(z.object({ weekday: z.number().int().min(1).max(7), open: z.string(), close: z.string() }).strict())
  .max(28)
  .refine(openingHoursValid, 'Opening hours must be HH:mm ranges per weekday without overlaps');

export const createActivitySchema = z
  .object({
    type: z.string().trim().min(1).max(60),
    name: requiredText(120),
  })
  .strict();

/** New activities are open every day 09:00–18:00 for 60 minutes until the provider changes it (ADR-0015). */
const DEFAULT_OPENING_HOURS: OpeningHours = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
  weekday,
  open: '09:00',
  close: '18:00',
}));

export const updateActivitySchema = z
  .object({
    type: z.string().trim().min(1).max(60),
    name: requiredText(120),
    description: optionalText(4000),
    durationMinutes: minutes(5, MAX_DURATION_MINUTES),
    openingHours: openingHoursSchema,
  })
  .partial()
  .strict();

export const statusSchema = z.object({ status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']) }).strict();

export const catalogSettingsSchema = z
  .object({
    bookingCutoffMinutes: minutes(0, 43200),
    cancellationCutoffMinutes: minutes(0, 43200),
    cancellationPolicy: optionalText(4000),
  })
  .partial()
  .strict();

export type ActivityView = {
  id: string;
  type: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  openingHours: OpeningHours;
  /** The organization's booking and cancellation cut-offs (Q-05), in minutes before the start. */
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  /** The organization's cancellation policy text (recorded only, Q-06). */
  cancellationPolicy: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
};
export type CatalogSettingsView = {
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
};

const DEFAULT_SETTINGS = { bookingCutoffMinutes: 60, cancellationCutoffMinutes: 1440, cancellationPolicy: null };

const provider = (ctx: AuthenticatedContext, permission?: Permission) => authorizeForKind(ctx, 'PROVIDER', permission);

const audit = (
  tx: TransactionClient,
  ctx: OrganizationContext,
  action: string,
  target: { type: string; id: string },
  changes?: Record<string, unknown>,
) =>
  recordAudit(tx, {
    actor: { type: 'USER', userId: ctx.user.id },
    organizationId: ctx.organization.organizationId,
    action,
    target,
    changes,
    requestId: ctx.requestId,
    ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: ctx.headers.get('user-agent'),
  });

type ActivityRow = Prisma.ActivityGetPayload<object>;

function toView(
  row: ActivityRow,
  settings: { bookingCutoffMinutes: number; cancellationCutoffMinutes: number; cancellationPolicy: string | null },
): ActivityView {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description,
    durationMinutes: row.durationMinutes,
    openingHours: row.openingHours as OpeningHours,
    bookingCutoffMinutes: settings.bookingCutoffMinutes,
    cancellationCutoffMinutes: settings.cancellationCutoffMinutes,
    cancellationPolicy: settings.cancellationPolicy,
    status: row.status,
  };
}

const issuesOf = (row: ActivityRow, hasPool: boolean) =>
  readinessIssues({
    name: row.name,
    durationMinutes: row.durationMinutes,
    openingHours: row.openingHours as OpeningHours,
    hasPool,
  });

const notReady = (issues: ReadinessIssue[]) =>
  new AppError('CONFLICT', 'The activity is not complete enough to be sold.', {
    extensions: { reason: 'NOT_READY', issues },
  });

async function settingsOf(client: Pick<TransactionClient, 'catalogSettings'>, organizationId: string) {
  return (await client.catalogSettings.findUnique({ where: { organizationId } })) ?? DEFAULT_SETTINGS;
}

/**
 * Lock an activity row of the organization inside the caller's transaction (ADR-0002: modules share the transaction
 * client). Used by `reservations` when the activity's pool changes, so readiness is checked against a stable activity.
 */
export async function lockActivity(tx: TransactionClient, organizationId: string, activityId: string) {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
  );
  const row = await tx.activity.findFirst({ where: { id: activityId, organizationId } });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return { status: row.status, issuesWith: (hasPool: boolean) => issuesOf(row, hasPool) };
}

/**
 * The activity as a booking sees it, inside the booking transaction: a share lock keeps duration and hours stable until
 * commit (edits take the row FOR UPDATE), while bookings of the same activity do not block each other.
 */
export async function readActivityForBooking(
  tx: TransactionClient,
  organizationId: string,
  activityId: string,
): Promise<ActivityView> {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR SHARE`,
  );
  const row = await tx.activity.findFirst({ where: { id: activityId, organizationId } });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(tx, organizationId));
}

/* ---------- queries ---------- */

export async function listActivities(ctx: AuthenticatedContext): Promise<ActivityView[]> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const [rows, settings] = await Promise.all([
    db().activity.findMany({ where: { organizationId }, orderBy: [{ status: 'asc' }, { createdAt: 'asc' }] }),
    settingsOf(db(), organizationId),
  ]);
  return rows.map((row) => toView(row, settings));
}

export async function getActivity(ctx: AuthenticatedContext, activityId: string): Promise<ActivityView> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const row = await db().activity.findFirst({ where: { id: activityId, organizationId } });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(db(), organizationId));
}

/**
 * Activities a provider has on sale (`ACTIVE`), for the agency booking flow (S7). No authorization here: callers have
 * already authorized the agency and checked that the provider is active (ADR-0012).
 */
export async function listSellableActivities(organizationId: string): Promise<ActivityView[]> {
  const [rows, settings] = await Promise.all([
    db().activity.findMany({
      where: { organizationId, status: 'ACTIVE' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    settingsOf(db(), organizationId),
  ]);
  return rows.map((row) => toView(row, settings));
}

/** One activity on sale (`ACTIVE`); anything else is not found (same caller contract as `listSellableActivities`). */
export async function getSellableActivity(organizationId: string, activityId: string): Promise<ActivityView> {
  const row = await db().activity.findFirst({ where: { id: activityId, organizationId, status: 'ACTIVE' } });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(db(), organizationId));
}

/** Names of activities by id (booking lists; ids come from rows the caller was already allowed to read). */
export async function activityNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db().activity.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Readiness issues of an activity given whether its pool is set (owned by `reservations`). */
export async function activityReadiness(ctx: AuthenticatedContext, activityId: string, hasPool: boolean) {
  const orgCtx = await provider(ctx);
  const row = await db().activity.findFirst({
    where: { id: activityId, organizationId: orgCtx.organization.organizationId },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return issuesOf(row, hasPool);
}

/* ---------- commands ---------- */

export async function createActivity(
  ctx: AuthenticatedContext,
  input: z.infer<typeof createActivitySchema>,
): Promise<ActivityView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  const id = uuidv7();
  await inTransaction(async (tx) => {
    await tx.activity.create({
      data: {
        id,
        organizationId,
        type: input.type,
        name: input.name,
        durationMinutes: 60,
        openingHours: DEFAULT_OPENING_HOURS,
      },
    });
    await audit(tx, orgCtx, 'activity.created', { type: 'activity', id }, { type: input.type, name: input.name });
  });
  return getActivity(orgCtx, id);
}

/**
 * Update an activity. An active activity must stay sellable: changes that would make it incomplete are refused
 * (deactivate it first). Bookings already made keep their times.
 */
export async function updateActivity(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof updateActivitySchema>,
  /** Whether the activity's pool is set (owned by `reservations`), read inside this transaction after the lock. */
  hasPool: (tx: TransactionClient) => Promise<boolean>,
): Promise<ActivityView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const before = await tx.activity.findFirst({ where: { id: activityId, organizationId } });
    if (!before) throw new AppError('NOT_FOUND', 'Activity not found.');
    const after = await tx.activity.update({
      where: { id: activityId },
      data: { ...input, version: { increment: 1 } },
    });
    if (after.status === 'ACTIVE') {
      const issues = issuesOf(after, await hasPool(tx));
      if (issues.length > 0) throw notReady(issues);
    }
    const changes = Object.fromEntries(
      Object.keys(input)
        .filter(
          (key) =>
            JSON.stringify((before as Record<string, unknown>)[key]) !==
            JSON.stringify((after as Record<string, unknown>)[key]),
        )
        .map((key) => [
          key,
          { from: (before as Record<string, unknown>)[key], to: (after as Record<string, unknown>)[key] },
        ]),
    );
    if (Object.keys(changes).length > 0)
      await audit(tx, orgCtx, 'activity.updated', { type: 'activity', id: activityId }, changes);
  });
  return getActivity(orgCtx, activityId);
}

/**
 * Status changes (DRAFT ⇄ ACTIVE → ARCHIVED, ARCHIVED → DRAFT). Activation requires readiness. Runs inside the caller's
 * transaction after the caller locked the activity with `lockActivity` (reservations passes whether a pool is set).
 */
export async function setActivityStatusInTx(
  tx: TransactionClient,
  ctx: OrganizationContext,
  activityId: string,
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED',
  hasPool: boolean,
) {
  const organizationId = ctx.organization.organizationId;
  const row = await tx.activity.findFirst({ where: { id: activityId, organizationId } });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  if (row.status === status) return;
  if (status === 'ACTIVE') {
    const issues = issuesOf(row, hasPool);
    if (issues.length > 0) throw notReady(issues);
  }
  await tx.activity.update({ where: { id: activityId }, data: { status, version: { increment: 1 } } });
  await audit(
    tx,
    ctx,
    'activity.status_changed',
    { type: 'activity', id: activityId },
    { status: { from: row.status, to: status } },
  );
}

/* ---------- organization defaults (Q-05) ---------- */

export async function getCatalogSettings(ctx: AuthenticatedContext): Promise<CatalogSettingsView> {
  const orgCtx = await provider(ctx);
  const s = await settingsOf(db(), orgCtx.organization.organizationId);
  return {
    bookingCutoffMinutes: s.bookingCutoffMinutes,
    cancellationCutoffMinutes: s.cancellationCutoffMinutes,
    cancellationPolicy: s.cancellationPolicy,
  };
}

export async function updateCatalogSettings(
  ctx: AuthenticatedContext,
  input: z.infer<typeof catalogSettingsSchema>,
): Promise<CatalogSettingsView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const before = await settingsOf(tx, organizationId);
    const data = {
      bookingCutoffMinutes: input.bookingCutoffMinutes,
      cancellationCutoffMinutes: input.cancellationCutoffMinutes,
      cancellationPolicy: input.cancellationPolicy,
    };
    await tx.catalogSettings.upsert({
      where: { organizationId },
      create: {
        organizationId,
        bookingCutoffMinutes: input.bookingCutoffMinutes ?? DEFAULT_SETTINGS.bookingCutoffMinutes,
        cancellationCutoffMinutes: input.cancellationCutoffMinutes ?? DEFAULT_SETTINGS.cancellationCutoffMinutes,
        cancellationPolicy: data.cancellationPolicy ?? null,
      },
      update: data,
    });
    await audit(
      tx,
      orgCtx,
      'catalog_settings.updated',
      { type: 'organization', id: organizationId },
      {
        bookingCutoffMinutes: {
          from: before.bookingCutoffMinutes,
          to: input.bookingCutoffMinutes ?? before.bookingCutoffMinutes,
        },
        cancellationCutoffMinutes: {
          from: before.cancellationCutoffMinutes,
          to: input.cancellationCutoffMinutes ?? before.cancellationCutoffMinutes,
        },
      },
    );
  });
  return getCatalogSettings(orgCtx);
}
