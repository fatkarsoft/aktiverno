import { Prisma } from '@/generated/prisma/client';
import type { TransactionClient } from '@/infrastructure/database/client';
import type { Window } from '../domain/capacity';

/**
 * What occupies pools over a time range (BR-CAP-01): unavailability windows plus active (unreleased) allocations of
 * bookings. Shared by availability, booking and capacity-reduction checks so they always count the same things.
 */
export async function busyWindows(
  client: Pick<TransactionClient, 'resourceUnavailability' | 'resourceAllocation'>,
  organizationId: string,
  poolIds: readonly string[],
  from: Date,
  to: Date,
  /** Leave out this booking's own allocations (editing it: what it holds is free for its new time). */
  excludeBookingId?: string,
): Promise<Map<string, Window[]>> {
  const result = new Map<string, Window[]>();
  if (poolIds.length === 0) return result;
  const overlap = { organizationId, poolId: { in: [...poolIds] }, startsAt: { lt: to }, endsAt: { gt: from } };
  const [unavailable, allocated] = await Promise.all([
    client.resourceUnavailability.findMany({
      where: overlap,
      select: { poolId: true, startsAt: true, endsAt: true, quantity: true },
    }),
    client.resourceAllocation.findMany({
      where: {
        ...overlap,
        releasedAt: null,
        ...(excludeBookingId ? { NOT: { bookingId: excludeBookingId, changeId: null } } : {}),
      },
      select: { poolId: true, startsAt: true, endsAt: true, quantity: true },
    }),
  ]);
  for (const w of [...unavailable, ...allocated]) {
    const list = result.get(w.poolId) ?? [];
    list.push({ start: w.startsAt.getTime(), end: w.endsAt.getTime(), quantity: w.quantity });
    result.set(w.poolId, list);
  }
  return result;
}

/** Lock pool rows in a stable order (no deadlocks between bookings needing several pools), scoped to the organization. */
export async function lockPools(tx: TransactionClient, organizationId: string, poolIds: readonly string[]) {
  const ids = [...new Set(poolIds)].sort();
  if (ids.length === 0) return [];
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM resource_pool WHERE id = ANY(${ids}::uuid[]) AND organization_id = ${organizationId} ORDER BY id FOR UPDATE`,
  );
  return tx.resourcePool.findMany({ where: { id: { in: ids }, organizationId } });
}
