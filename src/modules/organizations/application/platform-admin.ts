import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  findOrCreateUser,
  hasPassword,
  issueSetPasswordLink,
  requirePlatformAdmin,
  usersWithoutPassword,
  type AuthenticatedContext,
  type SetPasswordLink,
} from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { slugify } from '../domain/organization';
import { parseRoles, type OrganizationKind, type Role } from '../domain/permissions';
import { clientInfo, loadProfile, type OrganizationProfileView } from './manage-organization';
import { assertWithoutOrganization } from './members';
import type { AdminCreateOrganizationInput } from './organization-input';

/**
 * Platform administration of tenants (ADR-0012, FR-ADM): the Aktiverno administration creates organizations and
 * agencies with their first user, suspends and reactivates them, and issues set-password links. Platform admins are
 * not members of the organizations they manage; every action — reads of tenant data included (FR-ADM-04) — is audited
 * with actor type `PLATFORM_ADMIN`, on the target organization where there is one.
 */

const readAudit = (ctx: AuthenticatedContext, action: string, target: { type: string; id: string }, extra: object) =>
  inTransaction((tx) =>
    recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      action,
      target,
      requestId: ctx.requestId,
      ...clientInfo(ctx),
      ...extra,
    }),
  );

async function uniqueSlug(tx: TransactionClient, name: string, randomSuffix: boolean): Promise<string> {
  const base = slugify(name);
  // After a collision with a concurrent create, sequential candidates would collide again: use a random suffix.
  if (randomSuffix) return `${base}-${uuidv7().slice(-6)}`;
  const taken = new Set(
    (await tx.organization.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map(
      (o) => o.slug,
    ),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${uuidv7().slice(-8)}`;
}

const isUniqueViolation = (error: unknown, constraint: string) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'P2002' &&
  JSON.stringify((error as { meta?: unknown }).meta ?? '').includes(constraint);

export type CreatedOrganization = {
  organizationId: string;
  slug: string;
  kind: OrganizationKind;
  owner: { userId: string; email: string; created: boolean };
  /** Null when the owner already has a password (an existing account was attached). */
  setPasswordLink: SetPasswordLink | null;
};

/**
 * Create an organization or agency with its first user as owner. An existing user without an organization is attached
 * (one organization per user for now, ADR-0012); a user who already belongs to one is refused.
 */
export async function adminCreateOrganization(
  ctx: AuthenticatedContext,
  input: AdminCreateOrganizationInput,
): Promise<CreatedOrganization> {
  requirePlatformAdmin(ctx);
  for (let attempt = 1; ; attempt++) {
    try {
      return await createOnce(ctx, input, attempt > 1);
    } catch (error) {
      if (attempt >= 4 || !isUniqueViolation(error, 'organization_slug_key')) throw error;
    }
  }
}

async function createOnce(
  ctx: AuthenticatedContext,
  input: AdminCreateOrganizationInput,
  randomSlug: boolean,
): Promise<CreatedOrganization> {
  const organizationId = uuidv7();
  return inTransaction(async (tx) => {
    const owner = await findOrCreateUser(tx, input.owner);
    if (owner.isPlatformAdmin) {
      throw new AppError('CONFLICT', 'Platform admin accounts cannot belong to an organization.', {
        extensions: { reason: 'PLATFORM_ADMIN_ACCOUNT' },
      });
    }
    if (!owner.created) await assertWithoutOrganization(tx, owner.userId);
    const slug = await uniqueSlug(tx, input.name, randomSlug);
    await tx.organization.create({ data: { id: organizationId, name: input.name, slug } });
    await tx.member.create({ data: { id: uuidv7(), organizationId, userId: owner.userId, role: 'owner' } });
    await tx.organizationProfile.create({
      data: {
        organizationId,
        kind: input.kind,
        legalName: input.legalName,
        taxNumber: input.taxNumber ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
      },
    });
    await recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      organizationId,
      action: 'organization.created',
      target: { type: 'organization', id: organizationId },
      changes: { name: input.name, kind: input.kind, ownerUserId: owner.userId },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    });
    const email = (await tx.user.findUniqueOrThrow({ where: { id: owner.userId }, select: { email: true } })).email;
    // Issued in the same transaction: provisioning and its link succeed or fail together.
    const setPasswordLink = (await hasPassword(owner.userId, tx))
      ? null
      : await issueSetPasswordLink(owner.userId, { tx });
    return {
      organizationId,
      slug,
      kind: input.kind,
      owner: { userId: owner.userId, email, created: owner.created },
      setPasswordLink,
    };
  });
}

export type AdminOrganizationSummary = {
  organizationId: string;
  name: string;
  kind: OrganizationKind;
  status: 'ACTIVE' | 'SUSPENDED';
  memberCount: number;
  owners: { name: string; email: string }[];
  createdAt: string;
};

export async function adminListOrganizations(ctx: AuthenticatedContext): Promise<AdminOrganizationSummary[]> {
  requirePlatformAdmin(ctx);
  const rows = await db().organization.findMany({
    where: { profile: { isNot: null } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      name: true,
      createdAt: true,
      profile: { select: { kind: true, status: true } },
      members: { select: { role: true, user: { select: { name: true, email: true } } } },
    },
  });
  await readAudit(
    ctx,
    'platform.organizations_listed',
    { type: 'organization', id: '*' },
    {
      changes: { count: rows.length },
    },
  );
  return rows.map((row) => ({
    organizationId: row.id,
    name: row.name,
    kind: row.profile!.kind,
    status: row.profile!.status,
    memberCount: row.members.length,
    owners: row.members.filter((m) => parseRoles(m.role).includes('owner')).map((m) => m.user),
    createdAt: row.createdAt.toISOString(),
  }));
}

export type AdminMemberView = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role | null;
  passwordSet: boolean;
  joinedAt: string;
};

export async function adminGetOrganization(
  ctx: AuthenticatedContext,
  organizationId: string,
): Promise<{ organization: OrganizationProfileView; members: AdminMemberView[] }> {
  requirePlatformAdmin(ctx);
  const organization = await loadProfile(organizationId);
  const rows = await db().member.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
  });
  const withoutPassword = await usersWithoutPassword(rows.map((r) => r.user.id));
  await readAudit(ctx, 'organization.viewed', { type: 'organization', id: organizationId }, { organizationId });
  return {
    organization,
    members: rows.map((row) => ({
      memberId: row.id,
      userId: row.user.id,
      name: row.user.name,
      email: row.user.email,
      role: parseRoles(row.role)[0] ?? null,
      passwordSet: !withoutPassword.has(row.user.id),
      joinedAt: row.createdAt.toISOString(),
    })),
  };
}

/** Suspend or reactivate a tenant. Suspended organizations are blocked in every use case (`authorize`). */
export async function adminSetOrganizationStatus(
  ctx: AuthenticatedContext,
  organizationId: string,
  status: 'ACTIVE' | 'SUSPENDED',
): Promise<OrganizationProfileView> {
  requirePlatformAdmin(ctx);
  return inTransaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string }[]>(
      Prisma.sql`SELECT status::text FROM organization_profile WHERE organization_id = ${organizationId} FOR UPDATE`,
    );
    if (!rows[0]) throw new AppError('NOT_FOUND', 'Organization not found.');
    if (rows[0].status !== status) {
      await tx.organizationProfile.update({ where: { organizationId }, data: { status } });
      await recordAudit(tx, {
        actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
        organizationId,
        action: status === 'SUSPENDED' ? 'organization.suspended' : 'organization.reactivated',
        target: { type: 'organization', id: organizationId },
        changes: { status: { from: rows[0].status, to: status } },
        requestId: ctx.requestId,
        ...clientInfo(ctx),
      });
    }
    return loadProfile(organizationId, tx);
  });
}

/** A new set-password link for a member who has not chosen a password yet (lost or expired link). */
export async function adminIssueSetPasswordLink(
  ctx: AuthenticatedContext,
  organizationId: string,
  memberId: string,
): Promise<SetPasswordLink> {
  requirePlatformAdmin(ctx);
  return inTransaction(async (tx) => {
    const member = await tx.member.findFirst({ where: { id: memberId, organizationId }, select: { userId: true } });
    if (!member) throw new AppError('NOT_FOUND', 'Member not found.');
    const link = await issueSetPasswordLink(member.userId, { tx });
    await recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      organizationId,
      action: 'member.set_password_link_issued',
      target: { type: 'member', id: memberId },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    });
    return link;
  });
}
