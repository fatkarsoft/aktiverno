import { z } from 'zod';
import { serverEnv } from '@/config/env';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { invitationEmail } from '@/infrastructure/email/auth-emails';
import { mailer } from '@/infrastructure/email/mailer';
import { logger } from '@/infrastructure/logging/logger';
import { enqueueEvent } from '@/infrastructure/outbox/outbox';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { checkRoleChange, normalizeEmail, type MembershipViolation } from '../domain/membership-rules';
import { ROLES, effectivePermissions, isRole, parseRoles, type Permission, type Role } from '../domain/permissions';
import { authorize, type OrganizationContext } from './organization-context';
import { setActiveOrganization } from './manage-organization';

/** Members and invitations of the active organization (FR-ORG-04/05, SPR-003-T007). */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MEMBER_INVITED = 'MemberInvited';

export const inviteMemberSchema = z.object({ email: z.email().max(254), role: z.enum(ROLES) }).strict();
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
  if (permission && !effectivePermissions(roles, orgCtx.organization.capabilities).includes(permission)) {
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
};

export async function listMembers(ctx: AuthenticatedContext): Promise<MemberView[]> {
  const orgCtx = await authorize(ctx);
  const rows = await db().member.findMany({
    where: { organizationId: orgCtx.organization.organizationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
  });
  return rows.map((row) => ({
    memberId: row.id,
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    role: primaryRole(row.role),
    joinedAt: row.createdAt.toISOString(),
    isYou: row.user.id === ctx.user.id,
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

export type InvitationView = {
  invitationId: string;
  email: string;
  role: Role | null;
  expiresAt: string;
  invitedBy: string;
};

const pendingWhere = (now = new Date()) => ({ status: 'pending', expiresAt: { gt: now } });

export async function listInvitations(ctx: AuthenticatedContext): Promise<InvitationView[]> {
  const orgCtx = await authorize(ctx, 'member:invite');
  const rows = await db().invitation.findMany({
    where: { organizationId: orgCtx.organization.organizationId, ...pendingWhere() },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, email: true, role: true, expiresAt: true, inviter: { select: { name: true } } },
  });
  return rows.map((row) => ({
    invitationId: row.id,
    email: row.email,
    role: row.role && isRole(row.role) ? row.role : null,
    expiresAt: row.expiresAt.toISOString(),
    invitedBy: row.inviter.name,
  }));
}

/** FR-ORG-04: invite by email with a role. Re-inviting the same address replaces the pending invitation. */
export async function inviteMember(ctx: AuthenticatedContext, input: z.infer<typeof inviteMemberSchema>) {
  const orgCtx = await authorize(ctx, 'member:invite');
  const organizationId = orgCtx.organization.organizationId;
  const email = normalizeEmail(input.email);
  return inTransaction(async (tx) => {
    // Serialize invitations per organization + address (replacement below) and re-check the inviter under lock.
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`invitation:${organizationId}:${email}`}))`,
    );
    const actorRoles = await revalidateActor(tx, orgCtx, 'member:invite');
    const violation = checkRoleChange({
      actorRoles,
      targetCurrentRole: null,
      targetNewRole: input.role,
      ownerCount: 1,
    });
    if (violation) throw violationError(violation);
    const existing = await tx.member.findFirst({ where: { organizationId, user: { email } }, select: { id: true } });
    if (existing)
      throw new AppError('CONFLICT', 'This person is already a member.', { extensions: { reason: 'ALREADY_MEMBER' } });
    await tx.invitation.updateMany({
      where: { organizationId, email, status: 'pending' },
      data: { status: 'canceled' },
    });
    const invitationId = uuidv7();
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    await tx.invitation.create({
      data: { id: invitationId, organizationId, email, role: input.role, expiresAt, inviterId: ctx.user.id },
    });
    await audit(tx, orgCtx, 'member.invited', { type: 'invitation', id: invitationId }, { email, role: input.role });
    await enqueueEvent(tx, {
      type: MEMBER_INVITED,
      organizationId,
      aggregate: { type: 'invitation', id: invitationId },
      payload: { invitationId },
    });
    return { invitationId, email, role: input.role, expiresAt: expiresAt.toISOString() };
  });
}

export async function cancelInvitation(ctx: AuthenticatedContext, invitationId: string) {
  const orgCtx = await authorize(ctx, 'member:invite');
  await inTransaction(async (tx) => {
    await revalidateActor(tx, orgCtx, 'member:invite');
    const updated = await tx.invitation.updateMany({
      where: { id: invitationId, organizationId: orgCtx.organization.organizationId, status: 'pending' },
      data: { status: 'canceled' },
    });
    if (updated.count === 0) throw new AppError('NOT_FOUND', 'Invitation not found.');
    await audit(tx, orgCtx, 'member.invitation_canceled', { type: 'invitation', id: invitationId });
  });
}

/* ---------- Invitee side: the signed-in user whose email matches the invitation ---------- */

export type ReceivedInvitation = {
  invitationId: string;
  organizationName: string;
  inviterName: string;
  role: Role | null;
  expiresAt: string;
};

async function findReceived(ctx: AuthenticatedContext, where: Prisma.InvitationWhereInput) {
  const rows = await db().invitation.findMany({
    where: { ...where, email: normalizeEmail(ctx.user.email), ...pendingWhere() },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      role: true,
      expiresAt: true,
      organization: { select: { name: true } },
      inviter: { select: { name: true } },
    },
  });
  return rows.map((row): ReceivedInvitation => ({
    invitationId: row.id,
    organizationName: row.organization.name,
    inviterName: row.inviter.name,
    role: row.role && isRole(row.role) ? row.role : null,
    expiresAt: row.expiresAt.toISOString(),
  }));
}

/** Pending invitations addressed to the signed-in user's (verified) email. */
export async function listMyInvitations(ctx: AuthenticatedContext): Promise<ReceivedInvitation[]> {
  if (!ctx.user.emailVerified) return [];
  return findReceived(ctx, {});
}

/** One invitation for the signed-in user; anything else (other address, expired, answered) is not found. */
export async function getMyInvitation(ctx: AuthenticatedContext, invitationId: string): Promise<ReceivedInvitation> {
  const [invitation] = ctx.user.emailVerified ? await findReceived(ctx, { id: invitationId }) : [];
  if (!invitation) throw new AppError('NOT_FOUND', 'Invitation not found.');
  return invitation;
}

export async function respondToInvitation(ctx: AuthenticatedContext, invitationId: string, accept: boolean) {
  if (!ctx.user.emailVerified) throw new AppError('NOT_FOUND', 'Invitation not found.');
  const organizationId = await inTransaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM invitation WHERE id = ${invitationId} FOR UPDATE`);
    const invitation = await tx.invitation.findFirst({
      where: { id: invitationId, email: normalizeEmail(ctx.user.email), ...pendingWhere() },
    });
    if (!invitation) throw new AppError('NOT_FOUND', 'Invitation not found.');
    const actor = { type: 'USER' as const, userId: ctx.user.id };
    if (!accept) {
      await tx.invitation.update({ where: { id: invitationId }, data: { status: 'rejected' } });
      await recordAudit(tx, {
        actor,
        organizationId: invitation.organizationId,
        action: 'member.invitation_declined',
        target: { type: 'invitation', id: invitationId },
        requestId: ctx.requestId,
        ...clientInfo(ctx),
      });
      return null;
    }
    const profile = await tx.organizationProfile.findUnique({
      where: { organizationId: invitation.organizationId },
      select: { status: true },
    });
    if (profile?.status !== 'ACTIVE') throw new AppError('NOT_FOUND', 'Invitation not found.'); // suspended organizations take no new members
    const role = invitation.role && isRole(invitation.role) ? invitation.role : 'reservationStaff';
    const already = await tx.member.findFirst({
      where: { organizationId: invitation.organizationId, userId: ctx.user.id },
      select: { id: true },
    });
    const memberId = already?.id ?? uuidv7();
    if (!already)
      await tx.member.create({
        data: { id: memberId, organizationId: invitation.organizationId, userId: ctx.user.id, role },
      });
    await tx.invitation.update({ where: { id: invitationId }, data: { status: 'accepted' } });
    await recordAudit(tx, {
      actor,
      organizationId: invitation.organizationId,
      action: 'member.joined',
      target: { type: 'member', id: memberId },
      changes: { invitationId, role },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    });
    return invitation.organizationId;
  });
  if (organizationId) {
    try {
      await setActiveOrganization(ctx, organizationId);
    } catch (error) {
      logger.warn(
        { event: 'organization.activate_failed', requestId: ctx.requestId, err: error },
        'could not activate joined organization',
      );
    }
  }
  return { organizationId };
}

/* ---------- Outbox handler (worker) ---------- */

const ROLE_LABELS: Record<'tr' | 'en', Record<Role, string>> = {
  tr: {
    owner: 'Sahip',
    manager: 'Yönetici',
    reservationStaff: 'Rezervasyon personeli',
    salesStaff: 'Satış personeli',
    operationsStaff: 'Operasyon personeli',
  },
  en: {
    owner: 'Owner',
    manager: 'Manager',
    reservationStaff: 'Reservation staff',
    salesStaff: 'Sales staff',
    operationsStaff: 'Operations staff',
  },
};

/** Sends the invitation email for a `MemberInvited` event; skipped when the invitation is no longer pending. */
export async function sendInvitationEmail(invitationId: string): Promise<void> {
  const invitation = await db().invitation.findFirst({
    where: { id: invitationId, ...pendingWhere() },
    include: { organization: { include: { profile: true } }, inviter: { select: { name: true } } },
  });
  if (!invitation) return;
  const locale = invitation.organization.profile?.defaultLocale === 'en' ? 'en' : 'tr';
  const role = invitation.role && isRole(invitation.role) ? invitation.role : 'reservationStaff';
  const url = new URL(`/invitations/${invitation.id}`, serverEnv().BETTER_AUTH_URL).toString();
  await mailer().send(
    invitationEmail(locale, invitation.email, {
      inviterName: invitation.inviter.name,
      organizationName: invitation.organization.name,
      roleLabel: ROLE_LABELS[locale][role],
      url,
    }),
  );
}
