import { db } from '@/infrastructure/database/client';

export type AuditTrailEntry = {
  occurredAt: Date;
  action: string;
  actorType: 'USER' | 'SYSTEM' | 'PLATFORM_ADMIN';
  actorUserId: string | null;
  changes: Record<string, unknown> | null;
};

/**
 * Audit entries about one target as recorded in one organization's log, oldest first. Callers authorize: the target must
 * be visible to that organization (e.g. a booking of the provider, or an agency's own booking).
 */
export async function auditTrail(
  organizationId: string,
  target: { type: string; id: string },
  limit = 200,
): Promise<AuditTrailEntry[]> {
  const rows = await db().auditLog.findMany({
    where: { organizationId, targetType: target.type, targetId: target.id },
    orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { occurredAt: true, action: true, actorType: true, actorUserId: true, changes: true },
  });
  return rows.map((r) => ({ ...r, changes: (r.changes as Record<string, unknown> | null) ?? null }));
}
