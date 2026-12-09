import { randomBytes } from 'node:crypto';
import { serverEnv } from '@/config/env';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import type { AuthenticatedContext } from './current-user';

/**
 * Platform-managed accounts (ADR-0012): there is no public sign-up. The platform administration (or an organization
 * owner, for staff) creates the user; the user chooses a password through a one-time "set password" link.
 *
 * The link is a Better Auth password-reset token (`verification` row `reset-password:<token>` → user id), so setting
 * the password goes through Better Auth's own `/reset-password` endpoint (hashing, credential account creation,
 * session revocation, rate limits). `tests/integration/platform-admin.int.test.ts` pins this contract.
 */
export const SET_PASSWORD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_PREFIX = 'reset-password:';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export type SetPasswordLink = { url: string; expiresAt: string };

/** Platform administrators only (FR-IAM-06). Others get 404 so the admin area is not advertised. */
export function requirePlatformAdmin(ctx: AuthenticatedContext): void {
  if (!ctx.user.isPlatformAdmin) throw new AppError('NOT_FOUND', 'Not found.');
}

/**
 * Find or create the user for an email inside the caller's transaction. Email ownership is vouched for by whoever
 * creates the account and proven when the user opens the set-password link sent to (or handed over for) that address,
 * so the user is created verified. Returns whether the user already existed and whether it is a platform admin.
 */
export async function findOrCreateUser(
  tx: TransactionClient,
  input: { name: string; email: string },
): Promise<{ userId: string; created: boolean; isPlatformAdmin: boolean }> {
  const email = normalizeEmail(input.email);
  // Serializes concurrent creates for one address (the unique index would otherwise surface as a 500).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`user:${email}`}))`;
  const existing = await tx.user.findUnique({ where: { email }, select: { id: true, isPlatformAdmin: true } });
  if (existing) return { userId: existing.id, created: false, isPlatformAdmin: existing.isPlatformAdmin };
  const userId = uuidv7();
  await tx.user.create({ data: { id: userId, name: input.name.trim(), email, emailVerified: true } });
  return { userId, created: true, isPlatformAdmin: false };
}

/** Whether the user has chosen a password (credential account with a hash). */
export async function hasPassword(userId: string, client: Pick<TransactionClient, 'account'> = db()) {
  const account = await client.account.findFirst({
    where: { userId, providerId: 'credential', password: { not: null } },
    select: { id: true },
  });
  return account !== null;
}

/** Which of these users have not chosen a password yet. */
export async function usersWithoutPassword(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const withPassword = await db().account.findMany({
    where: { userId: { in: userIds }, providerId: 'credential', password: { not: null } },
    select: { userId: true },
  });
  const set = new Set(withPassword.map((a) => a.userId));
  return new Set(userIds.filter((id) => !set.has(id)));
}

/**
 * Issue a set-password link for a user who has not chosen a password yet. Earlier links of the user stop working.
 * Users with a password use "forgot password" instead: an owner or admin must not be able to take over an account.
 * Pass the caller's transaction so the link is issued atomically with the checks that authorized it.
 */
export async function issueSetPasswordLink(
  userId: string,
  options: { tx?: TransactionClient; forTenant?: boolean } = {},
): Promise<SetPasswordLink> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SET_PASSWORD_TTL_MS);
  const issue = async (tx: TransactionClient) => {
    const rows = await tx.$queryRaw<{ is_platform_admin: boolean }[]>`
      SELECT is_platform_admin FROM "user" WHERE id = ${userId} FOR UPDATE`;
    if (!rows[0]) throw new AppError('NOT_FOUND', 'User not found.');
    // Platform admin accounts are bootstrapped only through the CLI; tenants can never obtain access to them.
    if (options.forTenant && rows[0].is_platform_admin) throw new AppError('NOT_FOUND', 'User not found.');
    if (await hasPassword(userId, tx)) {
      throw new AppError('CONFLICT', 'This user has already set a password.', {
        extensions: { reason: 'PASSWORD_ALREADY_SET' },
      });
    }
    await tx.verification.deleteMany({ where: { value: userId, identifier: { startsWith: RESET_PREFIX } } });
    await tx.verification.create({
      data: { id: uuidv7(), identifier: `${RESET_PREFIX}${token}`, value: userId, expiresAt },
    });
  };
  if (options.tx) await issue(options.tx);
  else await inTransaction(issue);
  const url = new URL('/set-password', serverEnv().BETTER_AUTH_URL);
  url.searchParams.set('token', token);
  return { url: url.toString(), expiresAt: expiresAt.toISOString() };
}

/** Display names of users by id (audit trails, history views). Unknown ids are omitted. */
export async function userNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db().user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * Block or unblock an account inside the caller's transaction (platform administration, SPR-011). Blocking ends every
 * session at once; a blocked account cannot sign in (auth `session.create` hook). Returns the previous state and the
 * number of sessions ended. Platform admin accounts are managed only through the CLI and are never blocked here.
 */
export async function setUserDisabled(
  tx: TransactionClient,
  userId: string,
  disabled: boolean,
): Promise<{ wasDisabled: boolean; sessionsRevoked: number }> {
  const rows = await tx.$queryRaw<{ disabled_at: Date | null; is_platform_admin: boolean }[]>`
    SELECT disabled_at, is_platform_admin FROM "user" WHERE id = ${userId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new AppError('NOT_FOUND', 'User not found.');
  if (row.is_platform_admin) {
    throw new AppError('CONFLICT', 'Platform admin accounts cannot be blocked here.', {
      extensions: { reason: 'PLATFORM_ADMIN_ACCOUNT' },
    });
  }
  const wasDisabled = row.disabled_at !== null;
  if (wasDisabled !== disabled) {
    await tx.user.update({ where: { id: userId }, data: { disabledAt: disabled ? new Date() : null } });
  }
  // Also on unblock: a sign-in racing the block (hook read before the block committed) may have inserted a session
  // afterwards. It is refused while blocked (`getCurrentSession`) and must not come back to life when unblocked.
  // An unblock of an account that was never blocked leaves its sessions alone.
  const sessionsRevoked = disabled || wasDisabled ? (await tx.session.deleteMany({ where: { userId } })).count : 0;
  return { wasDisabled, sessionsRevoked };
}

/** End every session of a user (sign out everywhere). Returns the number of sessions ended. */
export async function revokeUserSessions(tx: TransactionClient, userId: string): Promise<number> {
  return (await tx.session.deleteMany({ where: { userId } })).count;
}
