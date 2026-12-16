import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  issueSetPasswordLink,
  requirePlatformAdmin,
  revokeUserSessions,
  setUserDisabled,
  usersWithoutPassword,
  type AuthenticatedContext,
  type SetPasswordLink,
} from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { parseRoles, type OrganizationKind, type Role } from '../domain/permissions';
import { clientInfo } from './manage-organization';

/**
 * Platform user management (SPR-011-T001, FR-ADM-01): every account across tenants, with its memberships. Blocking
 * ends the user's sessions and refuses new sign-ins. Platform admin accounts are listed but managed only through the
 * CLI. Every read and change is audited with actor type `PLATFORM_ADMIN` (FR-ADM-04), on the user's organization when
 * there is one.
 */

export const adminUserListSchema = z.object({
  /** Name or email, contains, case-insensitive. */
  q: z.string().trim().min(2).max(100).optional(),
  status: z.enum(['active', 'blocked', 'admin']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const adminUpdateUserSchema = z.object({ blocked: z.boolean() }).strict();

export type AdminUserMembership = {
  organizationId: string;
  name: string;
  kind: OrganizationKind;
  status: 'ACTIVE' | 'SUSPENDED';
  role: Role | null;
};

export type AdminUserSummary = {
  userId: string;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  blocked: boolean;
  passwordSet: boolean;
  memberships: AdminUserMembership[];
  createdAt: string;
};

export type AdminUserDetail = AdminUserSummary & {
  blockedAt: string | null;
  activeSessions: number;
  /** Most recent session activity (sign-in or daily refresh); null without a session. */
  lastActiveAt: string | null;
};

const userSelect = {
  id: true,
  name: true,
  email: true,
  isPlatformAdmin: true,
  disabledAt: true,
  createdAt: true,
  memberships: {
    where: { organization: { profile: { isNot: null } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      role: true,
      organization: { select: { id: true, name: true, profile: { select: { kind: true, status: true } } } },
    },
  },
} satisfies Prisma.UserSelect;

type UserRow = {
  id: string;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  disabledAt: Date | null;
  createdAt: Date;
  memberships: {
    role: string;
    organization: {
      id: string;
      name: string;
      profile: { kind: OrganizationKind; status: 'ACTIVE' | 'SUSPENDED' } | null;
    };
  }[];
};

const toSummary = (row: UserRow, withoutPassword: Set<string>): AdminUserSummary => ({
  userId: row.id,
  name: row.name,
  email: row.email,
  isPlatformAdmin: row.isPlatformAdmin,
  blocked: row.disabledAt !== null,
  passwordSet: !withoutPassword.has(row.id),
  memberships: row.memberships.map((m) => ({
    organizationId: m.organization.id,
    name: m.organization.name,
    kind: m.organization.profile!.kind,
    status: m.organization.profile!.status,
    role: parseRoles(m.role)[0] ?? null,
  })),
  createdAt: row.createdAt.toISOString(),
});

const encodeCursor = (row: { createdAt: Date; id: string }) =>
  Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const createdAt = new Date(at ?? '');
  if (!id || id.length > 64 || Number.isNaN(createdAt.getTime())) {
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor.', {
      errors: [{ pointer: '/cursor', code: 'CURSOR_INVALID' }],
    });
  }
  return { createdAt, id };
}

/** Users, newest first, a page at a time. */
export async function adminListUsers(
  ctx: AuthenticatedContext,
  query: z.input<typeof adminUserListSchema>,
): Promise<{ data: AdminUserSummary[]; nextCursor: string | null }> {
  requirePlatformAdmin(ctx);
  const q = adminUserListSchema.parse(query);
  const after = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await db().user.findMany({
    where: {
      ...(q.status === 'blocked' ? { disabledAt: { not: null } } : {}),
      ...(q.status === 'active' ? { disabledAt: null } : {}),
      ...(q.status === 'admin' ? { isPlatformAdmin: true } : {}),
      AND: [
        ...(q.q
          ? [
              {
                OR: [
                  { name: { contains: q.q, mode: 'insensitive' as const } },
                  { email: { contains: q.q, mode: 'insensitive' as const } },
                ],
              },
            ]
          : []),
        ...(after
          ? [{ OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }]
          : []),
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    select: userSelect,
  });
  const page = rows.slice(0, q.limit);
  const withoutPassword = await usersWithoutPassword(page.map((r) => r.id));
  await inTransaction((tx) =>
    audit(
      tx,
      ctx,
      null,
      'platform.users_listed',
      { type: 'user', id: '*' },
      { count: page.length, searched: q.q !== undefined },
    ),
  );
  return {
    data: page.map((row) => toSummary(row, withoutPassword)),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

/** One user with memberships and session activity. */
export async function adminGetUser(ctx: AuthenticatedContext, userId: string): Promise<AdminUserDetail> {
  requirePlatformAdmin(ctx);
  const row = await db().user.findUnique({ where: { id: userId }, select: userSelect });
  if (!row) throw new AppError('NOT_FOUND', 'User not found.');
  const now = new Date();
  const [withoutPassword, sessions] = await Promise.all([
    usersWithoutPassword([userId]),
    db().session.aggregate({
      where: { userId, expiresAt: { gt: now } },
      _count: { _all: true },
      _max: { updatedAt: true },
    }),
  ]);
  await inTransaction((tx) =>
    audit(tx, ctx, row.memberships[0]?.organization.id ?? null, 'user.viewed', { type: 'user', id: userId }),
  );
  return {
    ...toSummary(row, withoutPassword),
    blockedAt: row.disabledAt?.toISOString() ?? null,
    activeSessions: sessions._count._all,
    lastActiveAt: sessions._max.updatedAt?.toISOString() ?? null,
  };
}

/** Block (sessions end, sign-in refused) or unblock a user. Platform admin accounts are refused. */
export async function adminSetUserBlocked(
  ctx: AuthenticatedContext,
  userId: string,
  blocked: boolean,
): Promise<AdminUserDetail> {
  requirePlatformAdmin(ctx);
  await inTransaction(async (tx) => {
    const { wasDisabled, sessionsRevoked } = await setUserDisabled(tx, userId, blocked);
    if (wasDisabled === blocked) {
      // A repeated block still ends sessions that slipped in; every revocation is audited.
      if (sessionsRevoked > 0) {
        await audit(
          tx,
          ctx,
          await organizationOf(tx, userId),
          'user.sessions_revoked',
          { type: 'user', id: userId },
          {
            sessionsRevoked,
          },
        );
      }
      return;
    }
    await audit(
      tx,
      ctx,
      await organizationOf(tx, userId),
      blocked ? 'user.blocked' : 'user.unblocked',
      { type: 'user', id: userId },
      { sessionsRevoked },
    );
  });
  return adminGetUser(ctx, userId);
}

/** Sign the user out everywhere. */
export async function adminRevokeUserSessions(
  ctx: AuthenticatedContext,
  userId: string,
): Promise<{ sessionsRevoked: number }> {
  requirePlatformAdmin(ctx);
  return inTransaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { isPlatformAdmin: true } });
    if (!user) throw new AppError('NOT_FOUND', 'User not found.');
    if (user.isPlatformAdmin) {
      throw new AppError('CONFLICT', 'Platform admin accounts are managed through the CLI.', {
        extensions: { reason: 'PLATFORM_ADMIN_ACCOUNT' },
      });
    }
    const sessionsRevoked = await revokeUserSessions(tx, userId);
    await audit(
      tx,
      ctx,
      await organizationOf(tx, userId),
      'user.sessions_revoked',
      { type: 'user', id: userId },
      {
        sessionsRevoked,
      },
    );
    return { sessionsRevoked };
  });
}

/** A new set-password link for a user who has not chosen a password yet (any user, not only through a member row). */
export async function adminIssueUserSetPasswordLink(
  ctx: AuthenticatedContext,
  userId: string,
): Promise<SetPasswordLink> {
  requirePlatformAdmin(ctx);
  return inTransaction(async (tx) => {
    // Platform admin accounts are bootstrapped only through the CLI (`forTenant` refuses them as not found).
    const link = await issueSetPasswordLink(userId, { tx, forTenant: true });
    await audit(tx, ctx, await organizationOf(tx, userId), 'user.set_password_link_issued', {
      type: 'user',
      id: userId,
    });
    return link;
  });
}

async function organizationOf(tx: TransactionClient, userId: string): Promise<string | null> {
  const member = await tx.member.findFirst({
    where: { userId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { organizationId: true },
  });
  return member?.organizationId ?? null;
}

function audit(
  tx: TransactionClient,
  ctx: AuthenticatedContext,
  organizationId: string | null,
  action: string,
  target: { type: string; id: string },
  changes?: Record<string, unknown>,
) {
  return recordAudit(tx, {
    actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
    ...(organizationId ? { organizationId } : {}),
    action,
    target,
    ...(changes ? { changes } : {}),
    requestId: ctx.requestId,
    ...clientInfo(ctx),
  });
}

export type PlatformCounts = {
  providers: { active: number; suspended: number };
  agencies: { active: number; suspended: number };
  users: { total: number; blocked: number; activeLast30Days: number };
};

/** Platform overview for the admin start page (FR-RPT-03): counts only, no tenant data. */
export async function adminPlatformCounts(ctx: AuthenticatedContext): Promise<PlatformCounts> {
  requirePlatformAdmin(ctx);
  const since = new Date(Date.now() - 30 * 24 * 3_600_000);
  const [profiles, total, blocked, active] = await Promise.all([
    db().organizationProfile.groupBy({ by: ['kind', 'status'], _count: { _all: true } }),
    db().user.count({ where: { isPlatformAdmin: false } }),
    db().user.count({ where: { isPlatformAdmin: false, disabledAt: { not: null } } }),
    // Active = signed in within 30 days, or used a session that was refreshed within 30 days (Better Auth refreshes a
    // used session daily). The sign-in time survives signing out, which deletes the session.
    db().user.count({
      where: {
        isPlatformAdmin: false,
        OR: [{ lastSignInAt: { gte: since } }, { sessions: { some: { updatedAt: { gte: since } } } }],
      },
    }),
  ]);
  const count = (kind: OrganizationKind, status: 'ACTIVE' | 'SUSPENDED') =>
    profiles.find((p) => p.kind === kind && p.status === status)?._count._all ?? 0;
  return {
    providers: { active: count('PROVIDER', 'ACTIVE'), suspended: count('PROVIDER', 'SUSPENDED') },
    agencies: { active: count('AGENCY', 'ACTIVE'), suspended: count('AGENCY', 'SUSPENDED') },
    users: { total, blocked, activeLast30Days: active },
  };
}
