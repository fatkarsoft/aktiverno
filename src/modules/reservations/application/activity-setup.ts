import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  getActivity,
  lockActivity,
  replaceParticipantCategories,
  setActivityStatusInTx,
  updateActivity,
  activityReadiness,
  type ActivityView,
  type ReadinessIssue,
  type RequirementMode,
  type participantCategoriesSchema,
  type updateActivitySchema,
} from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { onActivityTimingChanged } from './sessions';

/**
 * Activity ↔ resource setup (FR-CAT-04, ADR-0011). Resource requirements belong to `reservations` (it owns pools and
 * allocations); activity data belongs to `catalog`. Changes that affect sellability lock the activity row via the catalog
 * contract in the same transaction and re-check readiness, so an ACTIVE activity never becomes unsellable.
 */
export const requirementsSchema = z
  .object({
    requirements: z
      .array(
        z
          .object({
            poolId: z.uuid(),
            mode: z.enum(['PER_PARTICIPANT', 'PER_BOOKING', 'PER_GROUP', 'PER_UNIT']),
            quantity: z.number().int().min(1).max(1000),
            groupSize: z.number().int().min(1).max(1000).nullish(),
          })
          .strict()
          .refine(
            (r) => (r.mode === 'PER_GROUP') === (r.groupSize != null),
            'groupSize is required exactly for PER_GROUP',
          ),
      )
      .max(10)
      .refine((list) => new Set(list.map((r) => r.poolId)).size === list.length, 'Each pool once'),
  })
  .strict();

export type RequirementView = {
  id: string;
  poolId: string;
  poolName: string;
  mode: RequirementMode;
  quantity: number;
  groupSize: number | null;
};
export type ActivityDetail = { activity: ActivityView; requirements: RequirementView[]; readiness: ReadinessIssue[] };

/** Organization of the (already authorized) caller; used to scope requirement reads. */
const organizationOf = async (ctx: AuthenticatedContext) => (await provider(ctx)).organization.organizationId;

const provider = (ctx: AuthenticatedContext, permission?: Permission) => authorizeForKind(ctx, 'PROVIDER', permission);

/**
 * Requirement modes of an activity, always scoped to the organization from the server-side context. Requirements whose pool
 * is archived count as missing (an archived pool cannot be sold), so activation and active checks see them as absent.
 */
const modesOf = async (tx: TransactionClient, organizationId: string, activityId: string) => {
  // Share-lock the pools first: archiving a pool takes its row FOR UPDATE and then checks for ACTIVE activities, so an
  // activation and an archival of the same pool serialize (whichever commits first, the other sees its result).
  await tx.$queryRaw(Prisma.sql`
    SELECT p.id FROM resource_pool p
    JOIN activity_resource_requirement r ON r.pool_id = p.id
    WHERE r.activity_id = ${activityId}::uuid AND r.organization_id = ${organizationId} AND p.organization_id = ${organizationId}
    ORDER BY p.id FOR SHARE OF p`);
  return (
    await tx.activityResourceRequirement.findMany({
      where: { activityId, organizationId, pool: { archivedAt: null } },
      select: { mode: true },
    })
  ).map((r) => r.mode);
};

/** Read-only variant for displaying readiness (no locks). */
const readModes = async (organizationId: string, activityId: string) =>
  (
    await db().activityResourceRequirement.findMany({
      where: { activityId, organizationId, pool: { archivedAt: null } },
      select: { mode: true },
    })
  ).map((r) => r.mode);

export async function listRequirements(ctx: AuthenticatedContext, activityId: string): Promise<RequirementView[]> {
  const orgCtx = await provider(ctx);
  const rows = await db().activityResourceRequirement.findMany({
    where: { activityId, organizationId: orgCtx.organization.organizationId },
    include: { pool: { select: { name: true } } },
    orderBy: [{ mode: 'asc' }, { id: 'asc' }],
  });
  return rows.map((r) => ({
    id: r.id,
    poolId: r.poolId,
    poolName: r.pool.name,
    mode: r.mode,
    quantity: r.quantity,
    groupSize: r.groupSize,
  }));
}

export async function getActivityDetail(ctx: AuthenticatedContext, activityId: string): Promise<ActivityDetail> {
  const orgCtx = await provider(ctx);
  const [activity, requirements] = await Promise.all([
    getActivity(orgCtx, activityId),
    listRequirements(orgCtx, activityId),
  ]);
  const readiness = await activityReadiness(
    orgCtx,
    activityId,
    await readModes(orgCtx.organization.organizationId, activityId),
  );
  return { activity, requirements, readiness };
}

export async function editActivity(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof updateActivitySchema>,
) {
  const organizationId = await organizationOf(ctx);
  await updateActivity(
    ctx,
    activityId,
    input,
    (tx) => modesOf(tx, organizationId, activityId),
    onActivityTimingChanged,
  );
  return getActivityDetail(ctx, activityId);
}

export async function editParticipantCategories(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof participantCategoriesSchema>,
) {
  const organizationId = await organizationOf(ctx);
  await replaceParticipantCategories(ctx, activityId, input, (tx) => modesOf(tx, organizationId, activityId));
  return getActivityDetail(ctx, activityId);
}

/**
 * FR-CAT-04: replace the resource requirements of an activity. Pools must be the organization's (else 404) and not
 * archived: a requirement on an archived pool is refused (409 `POOL_ARCHIVED`), never silently dropped.
 */
export async function replaceRequirements(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof requirementsSchema>,
) {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const activity = await lockActivity(tx, organizationId, activityId);
    const poolIds = input.requirements.map((r) => r.poolId).sort();
    if (poolIds.length > 0) {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM resource_pool WHERE id = ANY(${poolIds}::uuid[]) AND organization_id = ${organizationId} ORDER BY id FOR SHARE`,
      );
    }
    const pools = await tx.resourcePool.findMany({
      where: { id: { in: poolIds }, organizationId },
      select: { id: true, archivedAt: true },
    });
    if (pools.length !== new Set(poolIds).size) throw new AppError('NOT_FOUND', 'Resource pool not found.');
    const archived = pools.filter((p) => p.archivedAt !== null).map((p) => p.id);
    if (archived.length > 0) {
      throw new AppError('CONFLICT', 'Archived resource pools cannot be required.', {
        extensions: { reason: 'POOL_ARCHIVED', poolIds: archived },
      });
    }
    const modes = input.requirements.map((r) => r.mode);
    const issues = activity.issuesWith(modes);
    if (issues.includes('REQUIREMENT_MODE_INVALID')) {
      throw new AppError('VALIDATION_FAILED', 'These requirement modes do not fit the activity’s booking unit.', {
        errors: [{ pointer: '/requirements', code: 'REQUIREMENT_MODE_INVALID' }],
      });
    }
    if (activity.status === 'ACTIVE' && issues.length > 0) {
      throw new AppError('CONFLICT', 'The activity is not complete enough to be sold.', {
        extensions: { reason: 'NOT_READY', issues },
      });
    }
    await tx.activityResourceRequirement.deleteMany({ where: { activityId, organizationId } });
    await tx.activityResourceRequirement.createMany({
      data: input.requirements.map((r) => ({
        id: uuidv7(),
        organizationId,
        activityId,
        poolId: r.poolId,
        mode: r.mode,
        quantity: r.quantity,
        groupSize: r.groupSize ?? null,
      })),
    });
    await recordAudit(tx, {
      actor: { type: 'USER', userId: ctx.user.id },
      organizationId,
      action: 'activity.requirements_replaced',
      target: { type: 'activity', id: activityId },
      changes: { requirements: input.requirements },
      requestId: ctx.requestId,
      ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: ctx.headers.get('user-agent'),
    });
  });
  return getActivityDetail(ctx, activityId);
}

/** Activate, deactivate (draft) or archive an activity; activation requires readiness (incl. resource requirements). */
export async function changeActivityStatus(
  ctx: AuthenticatedContext,
  activityId: string,
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED',
) {
  const orgCtx = await provider(ctx, 'activity:manage');
  await inTransaction(async (tx) => {
    await lockActivity(tx, orgCtx.organization.organizationId, activityId);
    await setActivityStatusInTx(
      tx,
      orgCtx,
      activityId,
      status,
      await modesOf(tx, orgCtx.organization.organizationId, activityId),
    );
  });
  return getActivityDetail(ctx, activityId);
}

/** Pools used by ACTIVE activities cannot be archived (they would become unsellable). */
export async function poolInUseByActiveActivity(tx: TransactionClient, poolId: string): Promise<boolean> {
  const rows = await tx.activityResourceRequirement.findMany({ where: { poolId }, select: { activityId: true } });
  if (rows.length === 0) return false;
  return (await tx.activity.count({ where: { id: { in: rows.map((r) => r.activityId) }, status: 'ACTIVE' } })) > 0;
}
