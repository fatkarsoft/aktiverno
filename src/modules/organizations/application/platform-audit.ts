import { z } from 'zod';
import { db, inTransaction } from '@/infrastructure/database/client';
import { recordAudit, searchAuditLog } from '@/modules/audit';
import { requirePlatformAdmin, type AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { wallTimeToUtc } from '@/shared/zoned-time';
import { clientInfo } from './manage-organization';

/**
 * Platform audit viewer (SPR-011-T002, FR-ADM-03): the whole audit log, newest first, filtered and paged. Viewing it is
 * itself audited (`platform.audit_viewed`, on the filtered organization when there is one).
 */

/** A real calendar day `YYYY-MM-DD` (no `2026-02-30`, no `2026-99-99`). */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Invalid date.');
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .optional();

export const adminAuditQuerySchema = z.object({
  organizationId: id,
  actorUserId: id,
  actorType: z.enum(['USER', 'SYSTEM', 'PLATFORM_ADMIN']).optional(),
  /** Exact action or a prefix ending in `.` or `_` (e.g. `booking.`, `resource_`). */
  action: z
    .string()
    .trim()
    .regex(/^[a-z_]+(\.[a-z_]*)*$/)
    .max(80)
    .optional(),
  targetType: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
  targetId: id,
  /** Days in the platform time zone (Europe/Istanbul), inclusive. */
  from: day.optional(),
  to: day.optional(),
  /** `true`: include platform admins' page views (hidden by default unless the `platform.` category is chosen). */
  views: z.enum(['true', 'false']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type AdminAuditEntry = {
  id: string;
  occurredAt: string;
  actorType: 'USER' | 'SYSTEM' | 'PLATFORM_ADMIN';
  actor: { userId: string; name: string; email: string } | null;
  organization: { organizationId: string; name: string } | null;
  action: string;
  target: { type: string; id: string };
  changes: Record<string, unknown> | null;
  ip: string | null;
  requestId: string;
};

const encodeCursor = (row: { occurredAt: Date; id: string }) =>
  Buffer.from(`${row.occurredAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string): { occurredAt: Date; id: string } {
  const [at, rowId] = Buffer.from(cursor, 'base64url').toString().split('|');
  const occurredAt = new Date(at ?? '');
  if (!rowId || !z.uuid().safeParse(rowId).success || Number.isNaN(occurredAt.getTime())) {
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor.', {
      errors: [{ pointer: '/cursor', code: 'CURSOR_INVALID' }],
    });
  }
  return { occurredAt, id: rowId };
}

const startOfDay = (value: string) => wallTimeToUtc(`${value}T00:00`, TIME_ZONE);
const nextDay = (value: string) => {
  const d = new Date(`${value}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export async function adminSearchAudit(
  ctx: AuthenticatedContext,
  query: z.input<typeof adminAuditQuerySchema>,
): Promise<{ data: AdminAuditEntry[]; nextCursor: string | null }> {
  requirePlatformAdmin(ctx);
  const q = adminAuditQuerySchema.parse(query);
  const from = q.from ? startOfDay(q.from) : null;
  const to = q.to ? startOfDay(nextDay(q.to)) : null;
  if ((q.from && !from) || (q.to && !to)) {
    throw new AppError('VALIDATION_FAILED', 'Invalid date.', { errors: [{ pointer: '/from', code: 'DATE_INVALID' }] });
  }
  const rows = await searchAuditLog({
    ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
    ...(q.actorType ? { actorType: q.actorType } : {}),
    ...(q.action ? { action: q.action } : {}),
    ...(q.targetType ? { targetType: q.targetType } : {}),
    ...(q.targetId ? { targetId: q.targetId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(q.cursor ? { after: decodeCursor(q.cursor) } : {}),
    hideAdminViews: q.views !== 'true' && !q.action?.startsWith('platform.') && !q.action?.endsWith('.viewed'),
    limit: q.limit,
  });
  const page = rows.slice(0, q.limit);
  const userIds = [...new Set(page.map((r) => r.actorUserId).filter((v): v is string => v !== null))];
  const orgIds = [...new Set(page.map((r) => r.organizationId).filter((v): v is string => v !== null))];
  const [users, organizations] = await Promise.all([
    userIds.length
      ? db().user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : [],
    orgIds.length
      ? db().organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })
      : [],
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const orgById = new Map(organizations.map((o) => [o.id, o]));
  await inTransaction((tx) =>
    recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
      action: 'platform.audit_viewed',
      target: { type: 'audit_log', id: '*' },
      changes: {
        count: page.length,
        filters: Object.keys(q).filter((k) => k !== 'limit' && k !== 'cursor' && q[k as keyof typeof q] !== undefined),
      },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    }),
  );
  return {
    data: page.map((r) => {
      const user = r.actorUserId ? userById.get(r.actorUserId) : undefined;
      const organization = r.organizationId ? orgById.get(r.organizationId) : undefined;
      return {
        id: r.id,
        occurredAt: r.occurredAt.toISOString(),
        actorType: r.actorType,
        actor: user ? { userId: user.id, name: user.name, email: user.email } : null,
        organization: organization ? { organizationId: organization.id, name: organization.name } : null,
        action: r.action,
        target: { type: r.targetType, id: r.targetId },
        changes: r.changes,
        ip: r.ip,
        requestId: r.requestId,
      };
    }),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

/** Organization names for the audit filter (no tenant data beyond names; not audited). */
export async function adminOrganizationOptions(ctx: AuthenticatedContext): Promise<{ id: string; name: string }[]> {
  requirePlatformAdmin(ctx);
  return db().organization.findMany({
    where: { profile: { isNot: null } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true },
  });
}
