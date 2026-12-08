import { Prisma } from '@/generated/prisma/client';
import { auth } from '@/infrastructure/authentication/auth';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { logger } from '@/infrastructure/logging/logger';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { slugify } from '../domain/organization';
import type { Capability } from '../domain/permissions';
import { authorize, listMemberships, type Membership } from './organization-context';
import type { CreateOrganizationInput, UpdateOrganizationInput } from './organization-input';

const clientInfo = (ctx: AuthenticatedContext) => ({
  ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  userAgent: ctx.headers.get('user-agent'),
});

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

/**
 * FR-ORG-01: a verified user creates an organization and becomes its Owner. Organization, owner membership, profile and
 * audit entry are written in one transaction; the new organization becomes the session's active organization.
 */
export async function createOrganization(
  ctx: AuthenticatedContext,
  input: CreateOrganizationInput,
): Promise<Membership> {
  if (!ctx.user.emailVerified) throw new AppError('FORBIDDEN', 'Verify your email address first.');
  // A concurrent create can take the same slug between the check and the insert: retry with a random suffix.
  for (let attempt = 1; ; attempt++) {
    try {
      return await createOnce(ctx, input, attempt > 1);
    } catch (error) {
      if (attempt >= 4 || !isUniqueViolation(error, 'organization_slug_key')) throw error;
    }
  }
}

const isUniqueViolation = (error: unknown, constraint: string) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'P2002' &&
  JSON.stringify((error as { meta?: unknown }).meta ?? '').includes(constraint);

async function createOnce(
  ctx: AuthenticatedContext,
  input: CreateOrganizationInput,
  randomSlug: boolean,
): Promise<Membership> {
  const organizationId = uuidv7();
  const capabilities = input.capabilities as Capability[];
  const slug = await inTransaction(async (tx) => {
    const slug = await uniqueSlug(tx, input.name, randomSlug);
    await tx.organization.create({ data: { id: organizationId, name: input.name, slug } });
    await tx.member.create({ data: { id: uuidv7(), organizationId, userId: ctx.user.id, role: 'owner' } });
    await tx.organizationProfile.create({
      data: {
        organizationId,
        capabilities,
        legalName: input.legalName,
        country: input.country,
        timeZone: input.timeZone,
        defaultCurrency: input.defaultCurrency,
        defaultLocale: input.defaultLocale,
        taxNumber: input.taxNumber ?? null,
        contactEmail: input.contactEmail ?? null,
        contactPhone: input.contactPhone ?? null,
      },
    });
    await recordAudit(tx, {
      actor: { type: 'USER', userId: ctx.user.id },
      organizationId,
      action: 'organization.created',
      target: { type: 'organization', id: organizationId },
      changes: { name: input.name, capabilities },
      requestId: ctx.requestId,
      ...clientInfo(ctx),
    });
    return slug;
  });
  try {
    await setActiveOrganization(ctx, organizationId);
  } catch (error) {
    // The organization exists (committed); failing to switch must not report the create as failed. The user can
    // switch from the organization menu.
    logger.warn(
      { event: 'organization.activate_failed', requestId: ctx.requestId, err: error },
      'could not activate new organization',
    );
  }
  // Built from the committed values: a failing read after commit must not turn a successful create into an error.
  return {
    organizationId,
    name: input.name,
    slug,
    roles: ['owner'],
    capabilities,
    status: 'ACTIVE',
    timeZone: input.timeZone,
  };
}

/** Switch the session's active organization. Organizations the user is not a member of are reported as not found. */
export async function setActiveOrganization(ctx: AuthenticatedContext, organizationId: string): Promise<void> {
  const memberships = await listMemberships(ctx.user.id);
  if (!memberships.some((m) => m.organizationId === organizationId)) {
    throw new AppError('NOT_FOUND', 'Organization not found.');
  }
  await auth().api.setActiveOrganization({ headers: ctx.headers, body: { organizationId } });
}

export type OrganizationProfileView = {
  id: string;
  name: string;
  slug: string;
  legalName: string;
  capabilities: Capability[];
  status: 'ACTIVE' | 'SUSPENDED';
  country: string;
  timeZone: string;
  defaultCurrency: string;
  defaultLocale: string;
  taxNumber: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};

async function loadProfile(organizationId: string, client: Pick<TransactionClient, 'organization'> = db()) {
  const row = await client.organization.findUnique({ where: { id: organizationId }, include: { profile: true } });
  if (!row?.profile) throw new AppError('NOT_FOUND', 'Organization not found.');
  const p = row.profile;
  const view: OrganizationProfileView = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    legalName: p.legalName,
    capabilities: p.capabilities as Capability[],
    status: p.status,
    country: p.country,
    timeZone: p.timeZone,
    defaultCurrency: p.defaultCurrency,
    defaultLocale: p.defaultLocale,
    taxNumber: p.taxNumber,
    contactEmail: p.contactEmail,
    contactPhone: p.contactPhone,
  };
  return view;
}

/** Active organization profile with the caller's role(s) and effective permissions. Any member may read it. */
export async function getActiveOrganization(ctx: AuthenticatedContext) {
  const orgCtx = await authorize(ctx);
  return {
    organization: await loadProfile(orgCtx.organization.organizationId),
    membership: { roles: orgCtx.organization.roles, permissions: orgCtx.permissions },
  };
}

/** FR-ORG-02/03: update the active organization's profile (`organization:update`, owners only). Audited with the diff. */
export async function updateActiveOrganization(ctx: AuthenticatedContext, input: UpdateOrganizationInput) {
  const orgCtx = await authorize(ctx, 'organization:update');
  const organizationId = orgCtx.organization.organizationId;
  return inTransaction(async (tx) => {
    // Serialize concurrent updates so each audit diff compares against the state it actually changed.
    await tx.$queryRaw(
      Prisma.sql`SELECT organization_id FROM organization_profile WHERE organization_id = ${organizationId} FOR UPDATE`,
    );
    const before = await loadProfile(organizationId, tx);
    const { name, ...profile } = input;
    if (name !== undefined) await tx.organization.update({ where: { id: organizationId }, data: { name } });
    if (Object.keys(profile).length > 0) {
      await tx.organizationProfile.update({ where: { organizationId }, data: profile });
    }
    const after = await loadProfile(organizationId, tx);
    const changes = Object.fromEntries(
      (Object.keys(input) as (keyof OrganizationProfileView)[])
        .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
        .map((key) => [key, { from: before[key], to: after[key] }]),
    );
    if (Object.keys(changes).length > 0) {
      await recordAudit(tx, {
        actor: { type: 'USER', userId: ctx.user.id },
        organizationId,
        action: 'organization.updated',
        target: { type: 'organization', id: organizationId },
        changes,
        requestId: ctx.requestId,
        ...clientInfo(ctx),
      });
    }
    return after;
  });
}
