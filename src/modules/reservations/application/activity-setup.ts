import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  activityReadiness,
  getActivity,
  lockActivity,
  setActivityStatusInTx,
  updateActivity,
  type ActivityView,
  type ReadinessIssue,
  type updateActivitySchema,
} from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';

/**
 * Activity ↔ pool setup (FR-CAT-04, ADR-0016). The pool an activity sells belongs to `reservations` (it owns pools and
 * allocations); activity data belongs to `catalog`. Changes that affect sellability lock the activity row via the catalog
 * contract in the same transaction and re-check readiness, so an ACTIVE activity never becomes unsellable.
 */
export const activityPoolSchema = z.object({ poolId: z.uuid().nullable() }).strict();

export type ActivityPoolView = { poolId: string; poolName: string; quantity: number; archived: boolean };
export type ActivityDetail = { activity: ActivityView; pool: ActivityPoolView | null; readiness: ReadinessIssue[] };

const provider = (ctx: AuthenticatedContext, permission?: Permission) => authorizeForKind(ctx, 'PROVIDER', permission);

/**
 * Whether the activity sells a pool that is not archived, always scoped to the organization from the server-side context.
 * The pool row is share-locked: archiving a pool takes it FOR UPDATE and then checks for ACTIVE activities, so an
 * activation and an archival of the same pool serialize (whichever commits first, the other sees its result).
 */
const hasPoolIn = async (tx: TransactionClient, organizationId: string, activityId: string) => {
  const rows = await tx.$queryRaw<{ archived: boolean }[]>(Prisma.sql`
    SELECT p.archived_at IS NOT NULL AS archived FROM resource_pool p
    JOIN activity_pool a ON a.pool_id = p.id
    WHERE a.activity_id = ${activityId}::uuid AND a.organization_id = ${organizationId} AND p.organization_id = ${organizationId}
    FOR SHARE OF p`);
  return rows.some((r) => !r.archived);
};

/** The pool an activity sells (null when none is set). */
export async function poolOfActivity(organizationId: string, activityId: string): Promise<ActivityPoolView | null> {
  const row = await db().activityPool.findFirst({
    where: { activityId, organizationId },
    include: { pool: { select: { name: true, quantity: true, archivedAt: true } } },
  });
  return row
    ? { poolId: row.poolId, poolName: row.pool.name, quantity: row.pool.quantity, archived: !!row.pool.archivedAt }
    : null;
}

export async function getActivityDetail(ctx: AuthenticatedContext, activityId: string): Promise<ActivityDetail> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const [activity, pool] = await Promise.all([
    getActivity(orgCtx, activityId),
    poolOfActivity(organizationId, activityId),
  ]);
  const readiness = await activityReadiness(orgCtx, activityId, pool !== null && !pool.archived);
  return { activity, pool, readiness };
}

export async function editActivity(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof updateActivitySchema>,
) {
  const organizationId = (await provider(ctx)).organization.organizationId;
  await updateActivity(ctx, activityId, input, (tx) => hasPoolIn(tx, organizationId, activityId));
  return getActivityDetail(ctx, activityId);
}

/**
 * FR-CAT-04: set (or clear) the pool an activity sells. The pool must be the organization's (else 404) and not archived
 * (409 `POOL_ARCHIVED`). An active activity cannot lose its pool (409 `NOT_READY`).
 */
export async function setActivityPool(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof activityPoolSchema>,
) {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const activity = await lockActivity(tx, organizationId, activityId);
    if (input.poolId) {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM resource_pool WHERE id = ${input.poolId}::uuid AND organization_id = ${organizationId} FOR SHARE`,
      );
      const pool = await tx.resourcePool.findFirst({
        where: { id: input.poolId, organizationId },
        select: { archivedAt: true },
      });
      if (!pool) throw new AppError('NOT_FOUND', 'Resource pool not found.');
      if (pool.archivedAt) {
        throw new AppError('CONFLICT', 'Archived resource pools cannot be sold.', {
          extensions: { reason: 'POOL_ARCHIVED', poolIds: [input.poolId] },
        });
      }
    }
    const issues = activity.issuesWith(input.poolId !== null);
    if (activity.status === 'ACTIVE' && issues.length > 0) {
      throw new AppError('CONFLICT', 'The activity is not complete enough to be sold.', {
        extensions: { reason: 'NOT_READY', issues },
      });
    }
    const before = await tx.activityPool.findFirst({ where: { activityId, organizationId } });
    if ((before?.poolId ?? null) === input.poolId) return;
    await tx.activityPool.deleteMany({ where: { activityId, organizationId } });
    if (input.poolId) {
      await tx.activityPool.create({ data: { id: uuidv7(), organizationId, activityId, poolId: input.poolId } });
    }
    await recordAudit(tx, {
      actor: { type: 'USER', userId: ctx.user.id },
      organizationId,
      action: 'activity.pool_changed',
      target: { type: 'activity', id: activityId },
      changes: { poolId: { from: before?.poolId ?? null, to: input.poolId } },
      requestId: ctx.requestId,
      ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: ctx.headers.get('user-agent'),
    });
  });
  return getActivityDetail(ctx, activityId);
}

/** Activate, deactivate (draft) or archive an activity; activation requires readiness (incl. its pool). */
export async function changeActivityStatus(
  ctx: AuthenticatedContext,
  activityId: string,
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED',
) {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    await lockActivity(tx, organizationId, activityId);
    await setActivityStatusInTx(tx, orgCtx, activityId, status, await hasPoolIn(tx, organizationId, activityId));
  });
  return getActivityDetail(ctx, activityId);
}

/** Pools sold by ACTIVE activities cannot be archived (they would become unsellable). */
export async function poolInUseByActiveActivity(tx: TransactionClient, poolId: string): Promise<boolean> {
  const rows = await tx.activityPool.findMany({ where: { poolId }, select: { activityId: true } });
  if (rows.length === 0) return false;
  return (await tx.activity.count({ where: { id: { in: rows.map((r) => r.activityId) }, status: 'ACTIVE' } })) > 0;
}
