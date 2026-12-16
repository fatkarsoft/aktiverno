import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type OrganizationContext, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { wallTimeToUtc } from '@/shared/zoned-time';
import { peakQuantity } from '../domain/capacity';
import { busyWindows } from './busy';
import { poolInUseByActiveActivity } from './activity-setup';

/**
 * Resource pools, units and unavailability (FR-RES-01…05, SPR-004). Provider-only (BR-ROL-02). Every query is scoped to
 * the active organization from the server-side context. Capacity reductions are checked against unavailability here;
 * the check against booking allocations is added with the booking engine (S6, BR-CAP-06).
 */
const text = (max: number) => z.string().trim().min(1).max(max);

export const createPoolSchema = z
  .object({
    name: text(100),
    kind: text(60),
    quantity: z.number().int().min(0).max(10_000),
    tracksUnits: z.boolean().default(false),
  })
  .strict();
export const updatePoolSchema = z
  .object({ name: text(100), kind: text(60), quantity: z.number().int().min(0).max(10_000), archived: z.boolean() })
  .partial()
  .strict();
export const createUnitSchema = z.object({ code: text(40), name: text(100).nullish() }).strict();
export const updateUnitSchema = z
  .object({ code: text(40), name: text(100).nullable(), status: z.enum(['ACTIVE', 'RETIRED']) })
  .partial()
  .strict();
const wallTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'YYYY-MM-DDTHH:mm in the organization time zone');
export const createUnavailabilitySchema = z
  .object({
    poolId: z.uuid(),
    unitId: z.uuid().nullish(),
    quantity: z.number().int().min(1).max(10_000).optional(),
    startsAt: wallTime,
    endsAt: wallTime,
    reason: z.enum(['MAINTENANCE', 'BREAKDOWN', 'OTHER']),
    note: z.string().trim().max(500).nullish(),
  })
  .strict();

export type PoolView = {
  id: string;
  name: string;
  kind: string;
  quantity: number;
  tracksUnits: boolean;
  archived: boolean;
  activeUnits: number;
  upcomingUnavailability: number;
};
export type UnitView = { id: string; code: string; name: string | null; status: 'ACTIVE' | 'RETIRED' };
export type UnavailabilityView = {
  id: string;
  poolId: string;
  unitId: string | null;
  unitCode: string | null;
  quantity: number;
  startsAt: string;
  endsAt: string;
  reason: 'MAINTENANCE' | 'BREAKDOWN' | 'OTHER';
  note: string | null;
};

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

const conflict = (message: string, reason: string, extensions: Record<string, unknown> = {}) =>
  new AppError('CONFLICT', message, { extensions: { reason, ...extensions } });

const isUnique = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';

/** Lock the pool row (serializes capacity changes of one pool) and return it, scoped to the organization. */
async function lockPool(tx: TransactionClient, organizationId: string, poolId: string) {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM resource_pool WHERE id = ${poolId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
  );
  const pool = await tx.resourcePool.findFirst({ where: { id: poolId, organizationId } });
  if (!pool) throw new AppError('NOT_FOUND', 'Resource pool not found.');
  return pool;
}

const FAR_FUTURE = new Date('9999-12-31T00:00:00Z');

/**
 * Highest quantity in use at once from now on: unavailability windows plus allocations of bookings (BR-CAP-06 — the
 * pool can never shrink below what is already promised or out of service).
 */
async function futureBusyPeak(tx: TransactionClient, organizationId: string, poolId: string, now = new Date()) {
  const windows = (await busyWindows(tx, organizationId, [poolId], now, FAR_FUTURE)).get(poolId) ?? [];
  return peakQuantity(windows, now.getTime());
}

/* ---------- pools ---------- */

export async function listPools(
  ctx: AuthenticatedContext,
  options: { includeArchived?: boolean } = {},
): Promise<PoolView[]> {
  const orgCtx = await provider(ctx);
  const now = new Date();
  const pools = await db().resourcePool.findMany({
    where: {
      organizationId: orgCtx.organization.organizationId,
      ...(options.includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ name: 'asc' }],
    include: {
      _count: {
        select: { units: { where: { status: 'ACTIVE' } }, unavailability: { where: { endsAt: { gt: now } } } },
      },
    },
  });
  return pools.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    quantity: p.quantity,
    tracksUnits: p.tracksUnits,
    archived: p.archivedAt !== null,
    activeUnits: p._count.units,
    upcomingUnavailability: p._count.unavailability,
  }));
}

export async function getPool(ctx: AuthenticatedContext, poolId: string) {
  const orgCtx = await provider(ctx);
  const pool = (await listPools(orgCtx, { includeArchived: true })).find((p) => p.id === poolId);
  if (!pool) throw new AppError('NOT_FOUND', 'Resource pool not found.');
  const [units, unavailability] = await Promise.all([
    listUnits(orgCtx, poolId),
    listUnavailability(orgCtx, { poolId }),
  ]);
  return { pool, units, unavailability };
}

export async function createPool(
  ctx: AuthenticatedContext,
  input: z.infer<typeof createPoolSchema>,
): Promise<PoolView> {
  const orgCtx = await provider(ctx, 'resource:manage');
  const id = uuidv7();
  // A pool that tracks units starts empty: its quantity is the number of active units added to it.
  const quantity = input.tracksUnits ? 0 : input.quantity;
  try {
    await inTransaction(async (tx) => {
      await tx.resourcePool.create({
        data: {
          id,
          organizationId: orgCtx.organization.organizationId,
          name: input.name,
          kind: input.kind,
          quantity,
          tracksUnits: input.tracksUnits,
        },
      });
      await audit(
        tx,
        orgCtx,
        'resource_pool.created',
        { type: 'resource_pool', id },
        { name: input.name, kind: input.kind, quantity, tracksUnits: input.tracksUnits },
      );
    });
  } catch (error) {
    if (isUnique(error)) throw conflict('A resource pool with this name already exists.', 'DUPLICATE_NAME');
    throw error;
  }
  return {
    id,
    name: input.name,
    kind: input.kind,
    quantity,
    tracksUnits: input.tracksUnits,
    archived: false,
    activeUnits: 0,
    upcomingUnavailability: 0,
  };
}

export async function updatePool(ctx: AuthenticatedContext, poolId: string, input: z.infer<typeof updatePoolSchema>) {
  const orgCtx = await provider(ctx, 'resource:manage');
  const organizationId = orgCtx.organization.organizationId;
  try {
    await inTransaction(async (tx) => {
      const pool = await lockPool(tx, organizationId, poolId);
      if (input.quantity !== undefined && input.quantity !== pool.quantity) {
        if (pool.tracksUnits)
          throw conflict('The quantity of this pool is the number of its active units.', 'QUANTITY_FROM_UNITS');
        const peak = await futureBusyPeak(tx, organizationId, poolId);
        if (input.quantity < peak) {
          throw conflict(
            'The quantity cannot be lower than the resources already unavailable or booked.',
            'CAPACITY_CONFLICT',
            { minimum: peak },
          );
        }
      }
      if (input.archived === true && pool.archivedAt === null && (await poolInUseByActiveActivity(tx, poolId))) {
        throw conflict('This pool is used by an active activity.', 'POOL_IN_USE');
      }
      if (input.archived === true && pool.archivedAt === null) {
        const booked = await tx.resourceAllocation.count({
          where: { poolId, organizationId, releasedAt: null, endsAt: { gt: new Date() } },
        });
        if (booked > 0) throw conflict('Upcoming bookings use this pool.', 'POOL_HAS_BOOKINGS');
      }
      const data = {
        name: input.name,
        kind: input.kind,
        quantity: input.quantity,
        archivedAt: input.archived === undefined ? undefined : input.archived ? (pool.archivedAt ?? new Date()) : null,
        version: { increment: 1 },
      };
      await tx.resourcePool.update({ where: { id: poolId }, data });
      const changes: Record<string, { from: unknown; to: unknown }> = Object.fromEntries(
        (['name', 'kind', 'quantity'] as const)
          .filter((key) => input[key] !== undefined && input[key] !== pool[key])
          .map((key) => [key, { from: pool[key], to: input[key] }]),
      );
      if (input.archived !== undefined && input.archived !== (pool.archivedAt !== null))
        changes.archived = { from: pool.archivedAt !== null, to: input.archived };
      if (Object.keys(changes).length > 0)
        await audit(tx, orgCtx, 'resource_pool.updated', { type: 'resource_pool', id: poolId }, changes);
    });
  } catch (error) {
    if (isUnique(error)) throw conflict('A resource pool with this name already exists.', 'DUPLICATE_NAME');
    throw error;
  }
}

/* ---------- units ---------- */

export async function listUnits(ctx: AuthenticatedContext, poolId: string): Promise<UnitView[]> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  // Another organization's (or an unknown) pool is invisible, as on every other pool endpoint.
  if (!(await db().resourcePool.findFirst({ where: { id: poolId, organizationId }, select: { id: true } })))
    throw new AppError('NOT_FOUND', 'Resource pool not found.');
  const units = await db().resourceUnit.findMany({
    where: { poolId, organizationId },
    orderBy: [{ status: 'asc' }, { code: 'asc' }],
  });
  return units.map((u) => ({ id: u.id, code: u.code, name: u.name, status: u.status }));
}

/** Adding a unit to a pool that tracks units raises its quantity by one (FR-RES-02). */
export async function createUnit(
  ctx: AuthenticatedContext,
  poolId: string,
  input: z.infer<typeof createUnitSchema>,
): Promise<UnitView> {
  const orgCtx = await provider(ctx, 'resource:manage');
  const organizationId = orgCtx.organization.organizationId;
  const id = uuidv7();
  try {
    await inTransaction(async (tx) => {
      const pool = await lockPool(tx, organizationId, poolId);
      if (!pool.tracksUnits) throw conflict('This pool does not track individual units.', 'UNITS_NOT_TRACKED');
      await tx.resourceUnit.create({
        data: { id, organizationId, poolId, code: input.code, name: input.name ?? null },
      });
      await tx.resourcePool.update({
        where: { id: poolId },
        data: { quantity: { increment: 1 }, version: { increment: 1 } },
      });
      await audit(tx, orgCtx, 'resource_unit.created', { type: 'resource_unit', id }, { poolId, code: input.code });
    });
  } catch (error) {
    if (isUnique(error)) throw conflict('A unit with this code already exists in the pool.', 'DUPLICATE_CODE');
    throw error;
  }
  return { id, code: input.code, name: input.name ?? null, status: 'ACTIVE' };
}

/** Rename, retire or reactivate a unit. Retiring lowers the pool quantity and is refused if capacity is still needed. */
export async function updateUnit(ctx: AuthenticatedContext, unitId: string, input: z.infer<typeof updateUnitSchema>) {
  const orgCtx = await provider(ctx, 'resource:manage');
  const organizationId = orgCtx.organization.organizationId;
  try {
    await inTransaction(async (tx) => {
      const found = await tx.resourceUnit.findFirst({
        where: { id: unitId, organizationId },
        select: { poolId: true },
      });
      if (!found) throw new AppError('NOT_FOUND', 'Resource unit not found.');
      const pool = await lockPool(tx, organizationId, found.poolId);
      const unit = await tx.resourceUnit.findUniqueOrThrow({ where: { id: unitId } });
      let delta = 0;
      if (input.status && input.status !== unit.status) {
        delta = input.status === 'ACTIVE' ? 1 : -1;
        if (delta < 0) {
          const now = new Date();
          const ownWindows = await tx.resourceUnavailability.count({ where: { unitId, endsAt: { gt: now } } });
          if (ownWindows > 0)
            throw conflict('Remove the unit’s upcoming unavailability before retiring it.', 'UNIT_HAS_UNAVAILABILITY');
          const peak = await futureBusyPeak(tx, organizationId, pool.id, now);
          if (pool.quantity - 1 < peak) {
            throw conflict(
              'Retiring this unit would leave less capacity than is already unavailable or booked.',
              'CAPACITY_CONFLICT',
              { minimum: peak },
            );
          }
        }
      }
      await tx.resourceUnit.update({
        where: { id: unitId },
        data: { code: input.code, name: input.name, status: input.status },
      });
      if (delta !== 0)
        await tx.resourcePool.update({
          where: { id: pool.id },
          data: { quantity: { increment: delta }, version: { increment: 1 } },
        });
      const changes = Object.fromEntries(
        (['code', 'name', 'status'] as const)
          .filter((key) => input[key] !== undefined && input[key] !== unit[key])
          .map((key) => [key, { from: unit[key], to: input[key] }]),
      );
      if (Object.keys(changes).length > 0)
        await audit(tx, orgCtx, 'resource_unit.updated', { type: 'resource_unit', id: unitId }, changes);
    });
  } catch (error) {
    if (isUnique(error)) throw conflict('A unit with this code already exists in the pool.', 'DUPLICATE_CODE');
    throw error;
  }
}

/* ---------- unavailability ---------- */

export async function listUnavailability(
  ctx: AuthenticatedContext,
  filter: { poolId?: string; includePast?: boolean } = {},
): Promise<UnavailabilityView[]> {
  const orgCtx = await provider(ctx);
  const rows = await db().resourceUnavailability.findMany({
    where: {
      organizationId: orgCtx.organization.organizationId,
      ...(filter.poolId ? { poolId: filter.poolId } : {}),
      ...(filter.includePast ? {} : { endsAt: { gt: new Date() } }),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    include: { unit: { select: { code: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    poolId: r.poolId,
    unitId: r.unitId,
    unitCode: r.unit?.code ?? null,
    quantity: r.quantity,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    reason: r.reason,
    note: r.note,
  }));
}

/**
 * FR-RES-03: mark resources unavailable for a period (wall times in the organization's time zone). The total unavailable at
 * any instant may not exceed the pool quantity. A unit window takes exactly that unit (no overlapping windows per unit).
 */
export async function createUnavailability(
  ctx: AuthenticatedContext,
  input: z.infer<typeof createUnavailabilitySchema>,
): Promise<UnavailabilityView> {
  const orgCtx = await provider(ctx, 'resource-unavailability:manage');
  const organizationId = orgCtx.organization.organizationId;
  const startsAt = wallTimeToUtc(input.startsAt, TIME_ZONE);
  const endsAt = wallTimeToUtc(input.endsAt, TIME_ZONE);
  const invalid = (pointer: string, message: string) =>
    new AppError('VALIDATION_FAILED', message, { errors: [{ pointer, code: 'INVALID', message }] });
  if (!startsAt) throw invalid('/startsAt', 'Not a valid date and time.');
  if (!endsAt) throw invalid('/endsAt', 'Not a valid date and time.');
  if (endsAt <= startsAt) throw invalid('/endsAt', 'The end must be after the start.');
  const id = uuidv7();
  return inTransaction(async (tx) => {
    const pool = await lockPool(tx, organizationId, input.poolId);
    let unitCode: string | null = null;
    let quantity = input.quantity ?? 1;
    if (input.unitId) {
      const unit = await tx.resourceUnit.findFirst({ where: { id: input.unitId, poolId: pool.id, organizationId } });
      if (!unit) throw new AppError('NOT_FOUND', 'Resource unit not found.');
      if (unit.status !== 'ACTIVE') throw conflict('The unit is retired.', 'UNIT_RETIRED');
      unitCode = unit.code;
      quantity = 1;
    }
    const overlapping = await tx.resourceUnavailability.findMany({
      where: { poolId: pool.id, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { unitId: true },
    });
    if (input.unitId && overlapping.some((w) => w.unitId === input.unitId)) {
      throw conflict('This unit is already unavailable in that period.', 'UNIT_ALREADY_UNAVAILABLE');
    }
    // Bookings count too: taking resources out of service may not break what is already sold (BR-CAP-06).
    const windows = [
      ...((await busyWindows(tx, organizationId, [pool.id], startsAt, endsAt)).get(pool.id) ?? []),
      { start: startsAt.getTime(), end: endsAt.getTime(), quantity },
    ];
    const peak = peakQuantity(windows, startsAt.getTime(), endsAt.getTime());
    if (peak > pool.quantity) {
      throw conflict('More resources would be unavailable or booked than the pool has.', 'CAPACITY_CONFLICT', {
        available: pool.quantity - (peak - quantity),
      });
    }
    await tx.resourceUnavailability.create({
      data: {
        id,
        organizationId,
        poolId: pool.id,
        unitId: input.unitId ?? null,
        quantity,
        startsAt,
        endsAt,
        reason: input.reason,
        note: input.note ?? null,
        createdBy: ctx.user.id,
      },
    });
    await audit(
      tx,
      orgCtx,
      'resource_unavailability.created',
      { type: 'resource_unavailability', id },
      {
        poolId: pool.id,
        unitId: input.unitId ?? null,
        quantity,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        reason: input.reason,
      },
    );
    return {
      id,
      poolId: pool.id,
      unitId: input.unitId ?? null,
      unitCode,
      quantity,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      reason: input.reason,
      note: input.note ?? null,
    };
  });
}

export async function deleteUnavailability(ctx: AuthenticatedContext, id: string) {
  const orgCtx = await provider(ctx, 'resource-unavailability:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const found = await tx.resourceUnavailability.findFirst({
      where: { id, organizationId },
      select: { poolId: true },
    });
    if (!found) throw new AppError('NOT_FOUND', 'Unavailability not found.');
    await lockPool(tx, organizationId, found.poolId);
    // Re-read under the pool lock: a concurrent delete may have removed it meanwhile.
    const row = await tx.resourceUnavailability.findFirst({ where: { id, organizationId } });
    if (!row) throw new AppError('NOT_FOUND', 'Unavailability not found.');
    await tx.resourceUnavailability.delete({ where: { id } });
    await audit(
      tx,
      orgCtx,
      'resource_unavailability.deleted',
      { type: 'resource_unavailability', id },
      {
        poolId: row.poolId,
        quantity: row.quantity,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
      },
    );
  });
}
