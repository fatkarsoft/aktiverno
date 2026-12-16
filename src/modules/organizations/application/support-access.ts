import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import { requirePlatformAdmin, userNames, type AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { clientInfo } from './manage-organization';
import { authorize, type OrganizationContext } from './organization-context';

/**
 * Support access (Q-13, FR-ADM-04, SPR-011-T003). Platform admins see no tenant booking or guest data by default.
 * For a support case an admin opens a time-limited, read-only access to one organization with a written reason; every
 * read made under it is audited on that organization with the access id, and the organization's owners and admins can
 * see who looked, when and why. There is no impersonation and no write access.
 */

export const SUPPORT_ACCESS_MINUTES = [30, 60, 120] as const;

export const startSupportAccessSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    minutes: z.union([z.literal(30), z.literal(60), z.literal(120)]),
  })
  .strict();

export type SupportAccessView = {
  id: string;
  admin: string | null;
  reason: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  active: boolean;
};

/** An organization context for reads under an active support access: read-only permissions only. */
export type SupportContext = OrganizationContext & { supportAccessId: string };

/** Permissions granted under support access: reads only, never writes (Q-13). */
const SUPPORT_PERMISSIONS = ['booking:read'] as const;

type Row = {
  id: string;
  adminUserId: string;
  reason: string;
  startedAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
};

const toViews = async (rows: Row[], now = new Date()): Promise<SupportAccessView[]> => {
  const names = await userNames(rows.map((r) => r.adminUserId));
  return rows.map((r) => ({
    id: r.id,
    admin: names.get(r.adminUserId) ?? null,
    reason: r.reason,
    startedAt: r.startedAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    active: r.endedAt === null && r.expiresAt > now,
  }));
};

const activeWhere = (adminUserId: string, organizationId: string, now: Date) => ({
  adminUserId,
  organizationId,
  endedAt: null,
  expiresAt: { gt: now },
});

async function requireOrganization(organizationId: string) {
  const profile = await db().organizationProfile.findUnique({
    where: { organizationId },
    select: { kind: true, status: true, organization: { select: { name: true, slug: true } } },
  });
  if (!profile) throw new AppError('NOT_FOUND', 'Organization not found.');
  return profile;
}

/** Open a support access for the calling admin (one at a time per organization). */
export async function adminStartSupportAccess(
  ctx: AuthenticatedContext,
  organizationId: string,
  input: z.infer<typeof startSupportAccessSchema>,
): Promise<SupportAccessView> {
  requirePlatformAdmin(ctx);
  await requireOrganization(organizationId);
  const row = await inTransaction(async (tx) => {
    // Serializes concurrent starts by the same admin for the same organization.
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`support:${ctx.user.id}:${organizationId}`}))`,
    );
    const now = new Date();
    const existing = await tx.supportAccess.findFirst({ where: activeWhere(ctx.user.id, organizationId, now) });
    if (existing) {
      throw new AppError('CONFLICT', 'A support access is already open.', {
        extensions: { reason: 'SUPPORT_ACCESS_ACTIVE' },
      });
    }
    const created = await tx.supportAccess.create({
      data: {
        id: uuidv7(),
        organizationId,
        adminUserId: ctx.user.id,
        reason: input.reason,
        startedAt: now,
        expiresAt: new Date(now.getTime() + input.minutes * 60_000),
      },
    });
    await recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      organizationId,
      action: 'support.access_started',
      target: { type: 'support_access', id: created.id },
      changes: { reason: input.reason, minutes: input.minutes },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    });
    return created;
  });
  return (await toViews([row]))[0]!;
}

/** End the calling admin's open support access early. No-op when none is open. */
export async function adminEndSupportAccess(ctx: AuthenticatedContext, organizationId: string): Promise<void> {
  requirePlatformAdmin(ctx);
  await inTransaction(async (tx) => {
    const now = new Date();
    const open = await tx.supportAccess.findMany({
      where: activeWhere(ctx.user.id, organizationId, now),
      select: { id: true },
    });
    if (open.length === 0) return;
    await tx.supportAccess.updateMany({ where: { id: { in: open.map((o) => o.id) } }, data: { endedAt: now } });
    for (const { id } of open) {
      await recordAudit(tx, {
        actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
        organizationId,
        action: 'support.access_ended',
        target: { type: 'support_access', id },
        requestId: ctx.requestId,
        ...clientInfo(ctx),
      });
    }
  });
}

/** Support accesses to one organization, newest first, for the admin panel (any admin's). */
export async function adminListSupportAccesses(
  ctx: AuthenticatedContext,
  organizationId: string,
): Promise<{ mine: SupportAccessView | null; recent: SupportAccessView[] }> {
  requirePlatformAdmin(ctx);
  const now = new Date();
  const [rows, open] = await Promise.all([
    db().supportAccess.findMany({
      where: { organizationId },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: 20,
    }),
    // Looked up on its own: the caller's open access may be older than the latest 20 by other admins.
    db().supportAccess.findFirst({
      where: activeWhere(ctx.user.id, organizationId, now),
      orderBy: { expiresAt: 'desc' },
    }),
  ]);
  const [recent, mine] = await Promise.all([toViews(rows, now), open ? toViews([open], now) : Promise.resolve([])]);
  return { mine: mine[0] ?? null, recent };
}

/**
 * Gate for reads under support access: the caller is a platform admin with an open, unexpired access to this
 * organization. Returns a context with read-only permissions, scoped like a member of that organization.
 */
export async function authorizeSupport(ctx: AuthenticatedContext, organizationId: string): Promise<SupportContext> {
  requirePlatformAdmin(ctx);
  const profile = await requireOrganization(organizationId);
  const access = await db().supportAccess.findFirst({
    where: activeWhere(ctx.user.id, organizationId, new Date()),
    orderBy: { expiresAt: 'desc' },
    select: { id: true },
  });
  if (!access) {
    throw new AppError('FORBIDDEN', 'Open a support access first.', {
      extensions: { reason: 'SUPPORT_ACCESS_REQUIRED' },
    });
  }
  return {
    ...ctx,
    organization: {
      organizationId,
      name: profile.organization.name,
      slug: profile.organization.slug,
      roles: [],
      kind: profile.kind,
      status: profile.status,
    },
    permissions: [...SUPPORT_PERMISSIONS],
    supportAccessId: access.id,
  };
}

export const supportAccessListSchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const encodeCursor = (row: { startedAt: Date; id: string }) =>
  Buffer.from(`${row.startedAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string): { startedAt: Date; id: string } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const startedAt = new Date(at ?? '');
  if (!id || !z.uuid().safeParse(id).success || Number.isNaN(startedAt.getTime())) {
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor.', {
      errors: [{ pointer: '/cursor', code: 'CURSOR_INVALID' }],
    });
  }
  return { startedAt, id };
}

/**
 * Who opened support access to the caller's organization, newest first, a page at a time (owners and managers,
 * `audit:read`). The whole history is reachable through `nextCursor`.
 */
export async function listOwnSupportAccesses(
  ctx: AuthenticatedContext,
  query: z.input<typeof supportAccessListSchema> = {},
): Promise<{ data: SupportAccessView[]; nextCursor: string | null }> {
  const orgCtx = await authorize(ctx, 'audit:read');
  const q = supportAccessListSchema.parse(query);
  const after = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await db().supportAccess.findMany({
    where: {
      organizationId: orgCtx.organization.organizationId,
      ...(after
        ? { OR: [{ startedAt: { lt: after.startedAt } }, { startedAt: after.startedAt, id: { lt: after.id } }] }
        : {}),
    },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  return {
    data: await toViews(page),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}
