import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  findOrCreateUser,
  issueSetPasswordLink,
  usersWithoutPassword,
  type AuthenticatedContext,
  type SetPasswordLink,
} from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { checkRoleChange, type MembershipViolation } from '../domain/membership-rules';
import { ROLES, effectivePermissions, parseRoles, type Permission, type Role } from '../domain/permissions';
import { authorize, type OrganizationContext } from './organization-context';
import type { AddMemberInput } from './organization-input';

/**
 * Members of the active organization (FR-ORG-04/05). Since ADR-0012 there is no public sign-up and no email invitation:
 * an owner or manager adds a person directly and hands over a set-password link (emailed in a later sprint).
 */
export const updateMemberSchema = z.object({ role: z.enum(ROLES) }).strict();

const violationError = (violation: MembershipViolation) =>
  violation === 'LAST_OWNER'
    ? new AppError('CONFLICT', 'An organization must keep at least one owner.', {
        extensions: { reason: 'LAST_OWNER' },
      })
    : new AppError('FORBIDDEN', 'Only owners can grant or change the owner role.', {
        extensions: { reason: 'OWNER_ROLE_RESERVED' },
      });

const clientInfo = (ctx: AuthenticatedContext) => ({
  ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  userAgent: ctx.headers.get('user-agent'),
});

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
    ...clientInfo(ctx),
  });

/** Lock the organization's member rows so owner counting and role changes are serialized (BR-ROL-03). */
async function lockMembers(tx: TransactionClient, organizationId: string) {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM member WHERE organization_id = ${organizationId} ORDER BY id FOR UPDATE`,
  );
  const members = await tx.member.findMany({
    where: { organizationId },
    select: { id: true, userId: true, role: true },
  });
  const ownerCount = members.filter((m) => parseRoles(m.role).includes('owner')).length;
  return { members, ownerCount };
}

const primaryRole = (value: string): Role | null => parseRoles(value)[0] ?? null;

/**
 * Re-check the actor inside the transaction, after the locks are held: `authorize()` ran before, and a concurrent change
 * may have demoted or removed the actor meanwhile. Returns the actor's current roles.
 */
async function revalidateActor(
  tx: TransactionClient,
  orgCtx: OrganizationContext,
  permission?: Permission,
): Promise<Role[]> {
  const rows = await tx.$queryRaw<{ role: string }[]>(
    Prisma.sql`SELECT role FROM member WHERE organization_id = ${orgCtx.organization.organizationId} AND user_id = ${orgCtx.user.id} FOR SHARE`,
  );
  const roles = rows[0] ? parseRoles(rows[0].role) : [];
  if (roles.length === 0) throw new AppError('NOT_FOUND', 'Organization not found.');
  if (permission && !effectivePermissions(roles, orgCtx.organization.kind).includes(permission)) {
    throw new AppError('FORBIDDEN', 'You do not have permission to do this.', { extensions: { permission } });
  }
  return roles;
}

export type MemberView = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role | null;
  joinedAt: string;
  isYou: boolean;
  /** False until the person opens their set-password link. */
  passwordSet: boolean;
};

export async function listMembers(ctx: AuthenticatedContext): Promise<MemberView[]> {
  const orgCtx = await authorize(ctx);
  const rows = await db().member.findMany({
    where: { organizationId: orgCtx.organization.organizationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
  });
  const withoutPassword = await usersWithoutPassword(rows.map((row) => row.user.id));
  return rows.map((row) => ({
    memberId: row.id,
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    role: primaryRole(row.role),
    joinedAt: row.createdAt.toISOString(),
    isYou: row.user.id === ctx.user.id,
    passwordSet: !withoutPassword.has(row.user.id),
  }));
}

export async function updateMemberRole(ctx: AuthenticatedContext, memberId: string, role: Role) {
  const orgCtx = await authorize(ctx, 'member:update');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const { members, ownerCount } = await lockMembers(tx, organizationId);
    const actorRoles = await revalidateActor(tx, orgCtx, 'member:update');
    const target = members.find((m) => m.id === memberId);
    if (!target) throw new AppError('NOT_FOUND', 'Member not found.');
    const current = primaryRole(target.role);
    if (current === role) return;
    const violation = checkRoleChange({
      actorRoles,
      targetCurrentRole: current,
      targetNewRole: role,
      ownerCount,
    });
    if (violation) throw violationError(violation);
    await tx.member.update({ where: { id: memberId }, data: { role } });
    await audit(
      tx,
      orgCtx,
      'member.role_changed',
      { type: 'member', id: memberId },
      { role: { from: current, to: role } },
    );
  });
}

/** Remove a member (`member:remove`), or leave the organization yourself. The last owner cannot be removed. */
export async function removeMember(ctx: AuthenticatedContext, memberId: string) {
  const orgCtx = await authorize(ctx);
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const { members, ownerCount } = await lockMembers(tx, organizationId);
    const target = members.find((m) => m.id === memberId);
    if (!target) throw new AppError('NOT_FOUND', 'Member not found.');
    const leaving = target.userId === ctx.user.id;
    const actorRoles = await revalidateActor(tx, orgCtx, leaving ? undefined : 'member:remove');
    const current = primaryRole(target.role);
    const violation = checkRoleChange({
      actorRoles: leaving && current === 'owner' ? ['owner'] : actorRoles,
      targetCurrentRole: current,
      targetNewRole: null,
      ownerCount,
    });
    if (violation) throw violationError(violation);
    await tx.member.delete({ where: { id: memberId } });
    // Sessions pointing at this organization fall back to the user's other organizations (re-validated anyway).
    await tx.session.updateMany({
      where: { userId: target.userId, activeOrganizationId: organizationId },
      data: { activeOrganizationId: null },
    });
    await audit(
      tx,
      orgCtx,
      leaving ? 'member.left' : 'member.removed',
      { type: 'member', id: memberId },
      { userId: target.userId, role: current },
    );
  });
}

/** One organization per user for now (ADR-0012); the data model itself allows several. */
export async function assertWithoutOrganization(tx: TransactionClient, userId: string): Promise<void> {
  const membership = await tx.member.findFirst({ where: { userId }, select: { id: true } });
  if (membership) {
    throw new AppError('CONFLICT', 'This person already belongs to an organization.', {
      extensions: { reason: 'USER_HAS_ORGANIZATION' },
    });
  }
}

/**
 * Add a person to the active organization (`member:invite`) and return their set-password link. Only new addresses:
 * a tenant can never attach or obtain access to an existing account (another tenant's user, a removed user, a platform
 * admin); those cases go through the Aktiverno administration.
 */
export async function addMember(
  ctx: AuthenticatedContext,
  input: AddMemberInput,
): Promise<{ member: MemberView; setPasswordLink: SetPasswordLink }> {
  const orgCtx = await authorize(ctx, 'member:invite');
  const organizationId = orgCtx.organization.organizationId;
  const member = await inTransaction(async (tx) => {
    await lockMembers(tx, organizationId);
    const actorRoles = await revalidateActor(tx, orgCtx, 'member:invite');
    const violation = checkRoleChange({
      actorRoles,
      targetCurrentRole: null,
      targetNewRole: input.role,
      ownerCount: 1,
    });
    if (violation) throw violationError(violation);
    const user = await findOrCreateUser(tx, input);
    if (!user.created) {
      const here = await tx.member.findFirst({ where: { organizationId, userId: user.userId }, select: { id: true } });
      if (here) {
        throw new AppError('CONFLICT', 'This person is already a member.', {
          extensions: { reason: 'ALREADY_MEMBER' },
        });
      }
      throw new AppError('CONFLICT', 'This email address already has an account.', {
        extensions: { reason: 'EMAIL_IN_USE' },
      });
    }
    const memberId = uuidv7();
    const row = await tx.member.create({
      data: { id: memberId, organizationId, userId: user.userId, role: input.role },
      select: { createdAt: true, user: { select: { name: true, email: true } } },
    });
    await audit(
      tx,
      orgCtx,
      'member.added',
      { type: 'member', id: memberId },
      { userId: user.userId, role: input.role },
    );
    const setPasswordLink = await issueSetPasswordLink(user.userId, { tx, forTenant: true });
    const view: MemberView = {
      memberId,
      userId: user.userId,
      name: row.user.name,
      email: row.user.email,
      role: input.role,
      joinedAt: row.createdAt.toISOString(),
      isYou: false,
      passwordSet: false,
    };
    return { member: view, setPasswordLink };
  });
  return member;
}

/** A new set-password link for a member who has not chosen a password yet (`member:invite`). */
export async function issueMemberSetPasswordLink(
  ctx: AuthenticatedContext,
  memberId: string,
): Promise<SetPasswordLink> {
  const orgCtx = await authorize(ctx, 'member:invite');
  // Everything under the member locks: a concurrent promotion, demotion or removal cannot slip in before the link exists.
  return inTransaction(async (tx) => {
    const { members } = await lockMembers(tx, orgCtx.organization.organizationId);
    const actorRoles = await revalidateActor(tx, orgCtx, 'member:invite');
    const member = members.find((m) => m.id === memberId);
    if (!member) throw new AppError('NOT_FOUND', 'Member not found.');
    // Managers cannot hand out access to an owner account.
    if (primaryRole(member.role) === 'owner' && !actorRoles.includes('owner')) {
      throw violationError('OWNER_ROLE_RESERVED');
    }
    const link = await issueSetPasswordLink(member.userId, { tx, forTenant: true });
    await audit(tx, orgCtx, 'member.set_password_link_issued', { type: 'member', id: memberId });
    return link;
  });
}
