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

export type AuditSearch = {
  organizationId?: string;
  actorUserId?: string;
  actorType?: 'USER' | 'SYSTEM' | 'PLATFORM_ADMIN';
  /** Exact action, or a prefix ending in `.` or `_` (e.g. `booking.`, `resource_`). */
  action?: string;
  targetType?: string;
  targetId?: string;
  /** Inclusive lower and exclusive upper bound of `occurredAt`. */
  from?: Date;
  to?: Date;
  after?: { occurredAt: Date; id: string };
  /** Leave out platform admins' page views (`platform.*`, `organization.viewed`, `user.viewed`); support reads stay. */
  hideAdminViews?: boolean;
  limit: number;
};

/** Read-only admin actions that would otherwise flood the log view (they stay recorded). */
const ADMIN_VIEW_ACTIONS = ['organization.viewed', 'user.viewed'];

export type AuditLogEntry = {
  id: string;
  occurredAt: Date;
  actorType: 'USER' | 'SYSTEM' | 'PLATFORM_ADMIN';
  actorUserId: string | null;
  organizationId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  changes: Record<string, unknown> | null;
  ip: string | null;
  requestId: string;
};

/**
 * Platform-wide audit search, newest first (SPR-011-T002). Callers authorize (platform admins only) and record their
 * own read. Returns up to `limit + 1` rows so the caller can tell whether another page exists.
 */
export async function searchAuditLog(search: AuditSearch): Promise<AuditLogEntry[]> {
  const action = search.action
    ? search.action.endsWith('.') || search.action.endsWith('_')
      ? { startsWith: search.action }
      : search.action
    : undefined;
  const rows = await db().auditLog.findMany({
    where: {
      ...(search.organizationId ? { organizationId: search.organizationId } : {}),
      ...(search.actorUserId ? { actorUserId: search.actorUserId } : {}),
      ...(search.actorType ? { actorType: search.actorType } : {}),
      ...(action ? { action } : {}),
      ...(search.targetType ? { targetType: search.targetType } : {}),
      ...(search.targetId ? { targetId: search.targetId } : {}),
      ...(search.from || search.to
        ? { occurredAt: { ...(search.from ? { gte: search.from } : {}), ...(search.to ? { lt: search.to } : {}) } }
        : {}),
      AND: [
        ...(search.after
          ? [
              {
                OR: [
                  { occurredAt: { lt: search.after.occurredAt } },
                  { occurredAt: search.after.occurredAt, id: { lt: search.after.id } },
                ],
              },
            ]
          : []),
        ...(search.hideAdminViews
          ? [{ NOT: { action: { startsWith: 'platform.' } } }, { NOT: { action: { in: ADMIN_VIEW_ACTIONS } } }]
          : []),
      ],
    },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take: search.limit + 1,
    select: {
      id: true,
      occurredAt: true,
      actorType: true,
      actorUserId: true,
      organizationId: true,
      action: true,
      targetType: true,
      targetId: true,
      changes: true,
      ip: true,
      requestId: true,
    },
  });
  return rows.map((r) => ({ ...r, changes: (r.changes as Record<string, unknown> | null) ?? null }));
}
