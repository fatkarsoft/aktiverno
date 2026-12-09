import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type OrganizationContext, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import {
  openingHoursValid,
  participantLimitsValid,
  readinessIssues,
  type ActivityFacts,
  type BookingMode,
  type BookingUnit,
  type OpeningHours,
  type ReadinessIssue,
  type RequirementMode,
} from '../domain/activity';

/** Activities, participant categories and booking policy defaults (FR-CAT-01…05, ADR-0011, Q-05/Q-06). Provider-only. */
/** Turkish-only texts (ADR-0012): required ones are non-empty, optional ones may be null. */
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable();
const minutes = (min: number, max: number) => z.number().int().min(min).max(max);
const openingHoursSchema = z
  .array(z.object({ weekday: z.number().int().min(1).max(7), open: z.string(), close: z.string() }).strict())
  .max(28)
  .refine(openingHoursValid, 'Opening hours must be HH:mm ranges per weekday without overlaps');

/**
 * ADR-0015: every activity is sold by resource count (e.g. ATVs) for a fixed duration at the day's free start times, so
 * a new activity needs only a type and a name. `bookingMode`/`bookingUnit` are retired (sessions and per-person
 * activities): still accepted until their code is removed, defaulting to the one model.
 */
export const createActivitySchema = z
  .object({
    type: z.string().trim().min(1).max(60),
    name: requiredText(120),
    bookingMode: z.enum(['SESSION', 'RENTAL']).default('RENTAL'),
    bookingUnit: z.enum(['PARTICIPANT', 'RESOURCE']).default('RESOURCE'),
  })
  .strict();

/** New activities are open every day 09:00–18:00 until the provider changes it (ADR-0015). */
const DEFAULT_OPENING_HOURS: OpeningHours = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
  weekday,
  open: '09:00',
  close: '18:00',
}));
/** Rentals stay within one day (rentalIssues), so a fixed rental duration is at most 24 hours. */
const MAX_DAY_MINUTES = 1440;

export const updateActivitySchema = z
  .object({
    type: z.string().trim().min(1).max(60),
    name: requiredText(120),
    description: optionalText(4000),
    bookingMode: z.enum(['SESSION', 'RENTAL']),
    bookingUnit: z.enum(['PARTICIPANT', 'RESOURCE']),
    durationMinutes: minutes(1, 10080).nullable(),
    preparationMinutes: minutes(0, 1440),
    bufferMinutes: minutes(0, 1440),
    rentalMinMinutes: minutes(1, 10080).nullable(),
    rentalMaxMinutes: minutes(1, 10080).nullable(),
    rentalStepMinutes: minutes(1, 1440).nullable(),
    openingHours: openingHoursSchema.nullable(),
    minParticipants: z.number().int().min(1).max(10_000).nullable(),
    maxParticipantsPerBooking: z.number().int().min(1).max(10_000).nullable(),
    sessionCapacity: z.number().int().min(1).max(100_000).nullable(),
    maxParticipantsPerResource: z.number().int().min(1).max(100).nullable(),
    meetingPoint: z.string().trim().max(500).nullable(),
    requirements: optionalText(2000),
    confirmationMode: z.enum(['AUTO', 'MANUAL']),
    bookingCutoffMinutes: minutes(0, 43200).nullable(),
    cancellationCutoffMinutes: minutes(0, 43200).nullable(),
    cancellationPolicy: optionalText(4000),
    cancellationFeePercent: z.number().int().min(0).max(100).nullable(),
  })
  .partial()
  .strict();

export const participantCategoriesSchema = z
  .object({
    categories: z
      .array(
        z
          .object({
            code: z
              .string()
              .trim()
              .regex(/^[A-Z0-9_]{1,20}$/, 'UPPER_CASE code'),
            name: requiredText(60),
            capacityWeight: z.number().int().min(0).max(100),
            minAge: z.number().int().min(0).max(120).nullish(),
            maxAge: z.number().int().min(0).max(120).nullish(),
          })
          .strict(),
      )
      .max(10)
      .refine((list) => new Set(list.map((c) => c.code)).size === list.length, 'Codes must be unique'),
  })
  .strict();

export const statusSchema = z.object({ status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']) }).strict();

export const catalogSettingsSchema = z
  .object({
    bookingCutoffMinutes: minutes(0, 43200),
    cancellationCutoffMinutes: minutes(0, 43200),
    cancellationPolicy: optionalText(4000),
  })
  .partial()
  .strict();

export type ParticipantCategoryView = {
  id: string;
  code: string;
  name: string;
  capacityWeight: number;
  minAge: number | null;
  maxAge: number | null;
};
export type ActivityView = {
  id: string;
  type: string;
  name: string;
  description: string | null;
  bookingMode: BookingMode;
  bookingUnit: BookingUnit;
  durationMinutes: number | null;
  preparationMinutes: number;
  bufferMinutes: number;
  rentalMinMinutes: number | null;
  rentalMaxMinutes: number | null;
  rentalStepMinutes: number | null;
  openingHours: OpeningHours | null;
  minParticipants: number | null;
  maxParticipantsPerBooking: number | null;
  sessionCapacity: number | null;
  maxParticipantsPerResource: number | null;
  meetingPoint: string | null;
  requirements: string | null;
  confirmationMode: 'AUTO' | 'MANUAL';
  bookingCutoffMinutes: number | null;
  cancellationCutoffMinutes: number | null;
  /** Values in effect: the activity's own or the organization defaults. */
  effectiveBookingCutoffMinutes: number;
  effectiveCancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
  cancellationFeePercent: number | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  categories: ParticipantCategoryView[];
};
export type CatalogSettingsView = {
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
};

const DEFAULT_SETTINGS = { bookingCutoffMinutes: 60, cancellationCutoffMinutes: 1440, cancellationPolicy: null };

const provider = (ctx: AuthenticatedContext, permission?: Permission) => authorizeForKind(ctx, 'PROVIDER', permission);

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
    ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: ctx.headers.get('user-agent'),
  });

type ActivityRow = Prisma.ActivityGetPayload<{ include: { participantCategories: true } }>;

function toView(
  row: ActivityRow,
  settings: { bookingCutoffMinutes: number; cancellationCutoffMinutes: number },
): ActivityView {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description,
    bookingMode: row.bookingMode,
    bookingUnit: row.bookingUnit,
    durationMinutes: row.durationMinutes,
    preparationMinutes: row.preparationMinutes,
    bufferMinutes: row.bufferMinutes,
    rentalMinMinutes: row.rentalMinMinutes,
    rentalMaxMinutes: row.rentalMaxMinutes,
    rentalStepMinutes: row.rentalStepMinutes,
    openingHours: (row.openingHours as OpeningHours | null) ?? null,
    minParticipants: row.minParticipants,
    maxParticipantsPerBooking: row.maxParticipantsPerBooking,
    sessionCapacity: row.sessionCapacity,
    maxParticipantsPerResource: row.maxParticipantsPerResource,
    meetingPoint: row.meetingPoint,
    requirements: row.requirements,
    confirmationMode: row.confirmationMode,
    bookingCutoffMinutes: row.bookingCutoffMinutes,
    cancellationCutoffMinutes: row.cancellationCutoffMinutes,
    effectiveBookingCutoffMinutes: row.bookingCutoffMinutes ?? settings.bookingCutoffMinutes,
    effectiveCancellationCutoffMinutes: row.cancellationCutoffMinutes ?? settings.cancellationCutoffMinutes,
    cancellationPolicy: row.cancellationPolicy,
    cancellationFeePercent: row.cancellationFeePercent,
    status: row.status,
    categories: [...row.participantCategories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        capacityWeight: c.capacityWeight,
        minAge: c.minAge,
        maxAge: c.maxAge,
      })),
  };
}

const facts = (row: ActivityRow, requirementModes: RequirementMode[]): ActivityFacts => ({
  name: row.name,
  bookingMode: row.bookingMode,
  bookingUnit: row.bookingUnit,
  durationMinutes: row.durationMinutes,
  rentalMinMinutes: row.rentalMinMinutes,
  rentalMaxMinutes: row.rentalMaxMinutes,
  rentalStepMinutes: row.rentalStepMinutes,
  openingHours: (row.openingHours as OpeningHours | null) ?? null,
  sessionCapacity: row.sessionCapacity,
  categoryWeights: row.participantCategories.map((c) => c.capacityWeight),
  requirementModes,
});

const notReady = (issues: ReadinessIssue[]) =>
  new AppError('CONFLICT', 'The activity is not complete enough to be sold.', {
    extensions: { reason: 'NOT_READY', issues },
  });

async function settingsOf(client: Pick<TransactionClient, 'catalogSettings'>, organizationId: string) {
  return (await client.catalogSettings.findUnique({ where: { organizationId } })) ?? DEFAULT_SETTINGS;
}

/**
 * Lock an activity row of the organization inside the caller's transaction (ADR-0002: modules share the transaction
 * client). Used by `reservations` when resource requirements change, so readiness is checked against a stable activity.
 */
export async function lockActivity(tx: TransactionClient, organizationId: string, activityId: string) {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
  );
  const row = await tx.activity.findFirst({
    where: { id: activityId, organizationId },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return {
    status: row.status,
    bookingMode: row.bookingMode,
    bookingUnit: row.bookingUnit,
    durationMinutes: row.durationMinutes,
    sessionCapacity: row.sessionCapacity,
    issuesWith: (modes: RequirementMode[]) => readinessIssues(facts(row, modes)),
  };
}

/**
 * The activity as a booking sees it, inside the booking transaction: a share lock keeps rules and categories
 * stable until commit (edits take the row FOR UPDATE), while bookings of the same activity do not block each other.
 */
export async function readActivityForBooking(
  tx: TransactionClient,
  organizationId: string,
  activityId: string,
): Promise<ActivityView> {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR SHARE`,
  );
  const row = await tx.activity.findFirst({
    where: { id: activityId, organizationId },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(tx, organizationId));
}

/* ---------- queries ---------- */

export async function listActivities(ctx: AuthenticatedContext): Promise<ActivityView[]> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const [rows, settings] = await Promise.all([
    db().activity.findMany({
      where: { organizationId },
      include: { participantCategories: true },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    }),
    settingsOf(db(), organizationId),
  ]);
  return rows.map((row) => toView(row, settings));
}

export async function getActivity(ctx: AuthenticatedContext, activityId: string): Promise<ActivityView> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const row = await db().activity.findFirst({
    where: { id: activityId, organizationId },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(db(), organizationId));
}

/**
 * Activities a provider has on sale (`ACTIVE`), for the agency booking flow (S7). No authorization here: callers have
 * already authorized the agency and checked that the provider is active (ADR-0012).
 */
export async function listSellableActivities(organizationId: string): Promise<ActivityView[]> {
  const [rows, settings] = await Promise.all([
    db().activity.findMany({
      where: { organizationId, status: 'ACTIVE' },
      include: { participantCategories: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    settingsOf(db(), organizationId),
  ]);
  return rows.map((row) => toView(row, settings));
}

/** One activity on sale (`ACTIVE`); anything else is not found (same caller contract as `listSellableActivities`). */
export async function getSellableActivity(organizationId: string, activityId: string): Promise<ActivityView> {
  const row = await db().activity.findFirst({
    where: { id: activityId, organizationId, status: 'ACTIVE' },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return toView(row, await settingsOf(db(), organizationId));
}

/** Names of activities by id (booking lists; ids come from rows the caller was already allowed to read). */
export async function activityNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db().activity.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Readiness issues of an activity given its requirement modes (owned by `reservations`). */
export async function activityReadiness(
  ctx: AuthenticatedContext,
  activityId: string,
  requirementModes: RequirementMode[],
) {
  const orgCtx = await provider(ctx);
  const row = await db().activity.findFirst({
    where: { id: activityId, organizationId: orgCtx.organization.organizationId },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  return readinessIssues(facts(row, requirementModes));
}

/* ---------- commands ---------- */

export async function createActivity(
  ctx: AuthenticatedContext,
  input: z.infer<typeof createActivitySchema>,
): Promise<ActivityView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  const id = uuidv7();
  await inTransaction(async (tx) => {
    await tx.activity.create({
      data: {
        id,
        organizationId,
        type: input.type,
        name: input.name,
        bookingMode: input.bookingMode,
        bookingUnit: input.bookingUnit,
        // Sensible starting points; the editor completes the rest before activation. RENTAL (ADR-0015): one fixed
        // duration, which is also the minimum, maximum and start-time step of a rental.
        durationMinutes: 60,
        rentalMinMinutes: input.bookingMode === 'RENTAL' ? 60 : null,
        rentalMaxMinutes: input.bookingMode === 'RENTAL' ? 60 : null,
        rentalStepMinutes: input.bookingMode === 'RENTAL' ? 60 : null,
        openingHours: input.bookingMode === 'RENTAL' ? DEFAULT_OPENING_HOURS : Prisma.DbNull,
      },
    });
    if (input.bookingUnit === 'PARTICIPANT') {
      await tx.participantCategory.create({
        data: {
          id: uuidv7(),
          organizationId,
          activityId: id,
          code: 'ADULT',
          name: 'Yetişkin',
          capacityWeight: 1,
        },
      });
    }
    await audit(
      tx,
      orgCtx,
      'activity.created',
      { type: 'activity', id },
      { type: input.type, bookingMode: input.bookingMode, bookingUnit: input.bookingUnit },
    );
  });
  return getActivity(orgCtx, id);
}

export type ActivityTimingChange = {
  organizationId: string;
  activityId: string;
  before: { bookingMode: BookingMode; durationMinutes: number | null };
  after: { bookingMode: BookingMode; durationMinutes: number | null };
};

/**
 * Update an activity. Mode and unit are fixed once the activity has been active (bookings will depend on them). An
 * active activity must stay sellable: changes that would make it incomplete are refused (deactivate it first).
 */
export async function updateActivity(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof updateActivitySchema>,
  /** Reads the requirement modes (owned by `reservations`) inside this transaction, after the activity lock. */
  requirementModes: (tx: TransactionClient) => Promise<RequirementMode[]>,
  /** Lets `reservations` adjust what depends on the activity (sessions) in the same transaction. */
  afterUpdate?: (tx: TransactionClient, change: ActivityTimingChange) => Promise<void>,
): Promise<ActivityView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const before = await tx.activity.findFirst({
      where: { id: activityId, organizationId },
      include: { participantCategories: true },
    });
    if (!before) throw new AppError('NOT_FOUND', 'Activity not found.');
    const modes = await requirementModes(tx);
    const structural =
      (input.bookingMode && input.bookingMode !== before.bookingMode) ||
      (input.bookingUnit && input.bookingUnit !== before.bookingUnit);
    if (structural && before.status !== 'DRAFT') {
      throw new AppError('CONFLICT', 'Booking mode and unit can only change while the activity is a draft.', {
        extensions: { reason: 'STRUCTURE_LOCKED' },
      });
    }
    const { name, description, requirements, cancellationPolicy, openingHours, ...rest } = input;
    const rental = (input.bookingMode ?? before.bookingMode) === 'RENTAL';
    // ADR-0015: a rental's duration is fixed — the duration is also its minimum, maximum and start-time step.
    const fixedDuration =
      rental && input.durationMinutes != null
        ? {
            rentalMinMinutes: input.durationMinutes,
            rentalMaxMinutes: input.durationMinutes,
            rentalStepMinutes: input.durationMinutes,
          }
        : {};
    if (rental && input.durationMinutes != null && input.durationMinutes > MAX_DAY_MINUTES) {
      throw new AppError('VALIDATION_FAILED', 'A booking lasts at most one day.', {
        errors: [{ pointer: '/durationMinutes', code: 'TOO_LONG' }],
      });
    }
    const after = await tx.activity.update({
      where: { id: activityId },
      data: {
        ...rest,
        ...fixedDuration,
        name,
        description,
        requirements,
        cancellationPolicy,
        openingHours: openingHours === undefined ? undefined : openingHours === null ? Prisma.DbNull : openingHours,
        version: { increment: 1 },
      },
      include: { participantCategories: true },
    });
    // Checked on the merged result: a partial update may change either limit.
    if (!participantLimitsValid(after.minParticipants, after.maxParticipantsPerBooking)) {
      throw new AppError('VALIDATION_FAILED', 'The minimum number of participants exceeds the maximum.', {
        errors: [{ pointer: '/minParticipants', code: 'MIN_ABOVE_MAX' }],
        extensions: { reason: 'MIN_ABOVE_MAX' },
      });
    }
    if (structural && after.bookingUnit === 'RESOURCE')
      await tx.participantCategory.deleteMany({ where: { activityId } });
    await afterUpdate?.(tx, {
      organizationId,
      activityId,
      before: { bookingMode: before.bookingMode, durationMinutes: before.durationMinutes },
      after: { bookingMode: after.bookingMode, durationMinutes: after.durationMinutes },
    });
    if (after.status === 'ACTIVE') {
      const issues = readinessIssues(facts(after, modes));
      if (issues.length > 0) throw notReady(issues);
    }
    const changes = Object.fromEntries(
      Object.keys(input)
        .filter(
          (key) =>
            JSON.stringify((before as Record<string, unknown>)[key]) !==
            JSON.stringify((after as Record<string, unknown>)[key]),
        )
        .map((key) => [
          key,
          { from: (before as Record<string, unknown>)[key], to: (after as Record<string, unknown>)[key] },
        ]),
    );
    if (Object.keys(changes).length > 0)
      await audit(tx, orgCtx, 'activity.updated', { type: 'activity', id: activityId }, changes);
  });
  return getActivity(orgCtx, activityId);
}

/** FR-CAT-03: replace the participant categories (activities booked by participants only). */
export async function replaceParticipantCategories(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof participantCategoriesSchema>,
  /** Reads the requirement modes (owned by `reservations`) inside this transaction, after the activity lock. */
  requirementModes: (tx: TransactionClient) => Promise<RequirementMode[]>,
): Promise<ActivityView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const activity = await tx.activity.findFirst({ where: { id: activityId, organizationId } });
    if (!activity) throw new AppError('NOT_FOUND', 'Activity not found.');
    const modes = await requirementModes(tx);
    if (activity.bookingUnit !== 'PARTICIPANT') {
      throw new AppError('CONFLICT', 'This activity is booked by resource count and has no participant categories.', {
        extensions: { reason: 'CATEGORIES_NOT_USED' },
      });
    }
    for (const c of input.categories) {
      if (c.minAge != null && c.maxAge != null && c.minAge > c.maxAge) {
        throw new AppError('VALIDATION_FAILED', 'The minimum age must not exceed the maximum age.', {
          errors: [{ pointer: '/categories', code: 'INVALID' }],
        });
      }
    }
    await tx.participantCategory.deleteMany({ where: { activityId } });
    await tx.participantCategory.createMany({
      data: input.categories.map((c, index) => ({
        id: uuidv7(),
        organizationId,
        activityId,
        code: c.code,
        name: c.name,
        capacityWeight: c.capacityWeight,
        minAge: c.minAge ?? null,
        maxAge: c.maxAge ?? null,
        sortOrder: index,
      })),
    });
    const after = await tx.activity.findUniqueOrThrow({
      where: { id: activityId },
      include: { participantCategories: true },
    });
    if (after.status === 'ACTIVE') {
      const issues = readinessIssues(facts(after, modes));
      if (issues.length > 0) throw notReady(issues);
    }
    await audit(
      tx,
      orgCtx,
      'activity.categories_replaced',
      { type: 'activity', id: activityId },
      {
        categories: input.categories.map((c) => ({ code: c.code, capacityWeight: c.capacityWeight })),
      },
    );
  });
  return getActivity(orgCtx, activityId);
}

/**
 * Status changes (DRAFT ⇄ ACTIVE → ARCHIVED, ARCHIVED → DRAFT). Activation requires readiness. Runs inside the caller's
 * transaction after the caller locked the activity with `lockActivity` (reservations passes its requirement modes).
 */
export async function setActivityStatusInTx(
  tx: TransactionClient,
  ctx: OrganizationContext,
  activityId: string,
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED',
  requirementModes: RequirementMode[],
) {
  const organizationId = ctx.organization.organizationId;
  const row = await tx.activity.findFirst({
    where: { id: activityId, organizationId },
    include: { participantCategories: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Activity not found.');
  if (row.status === status) return;
  if (status === 'ACTIVE') {
    const issues = readinessIssues(facts(row, requirementModes));
    if (issues.length > 0) throw notReady(issues);
  }
  await tx.activity.update({ where: { id: activityId }, data: { status, version: { increment: 1 } } });
  await audit(
    tx,
    ctx,
    'activity.status_changed',
    { type: 'activity', id: activityId },
    { status: { from: row.status, to: status } },
  );
}

/* ---------- organization defaults (Q-05) ---------- */

export async function getCatalogSettings(ctx: AuthenticatedContext): Promise<CatalogSettingsView> {
  const orgCtx = await provider(ctx);
  const s = await settingsOf(db(), orgCtx.organization.organizationId);
  return {
    bookingCutoffMinutes: s.bookingCutoffMinutes,
    cancellationCutoffMinutes: s.cancellationCutoffMinutes,
    cancellationPolicy: s.cancellationPolicy,
  };
}

export async function updateCatalogSettings(
  ctx: AuthenticatedContext,
  input: z.infer<typeof catalogSettingsSchema>,
): Promise<CatalogSettingsView> {
  const orgCtx = await provider(ctx, 'activity:manage');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    const before = await settingsOf(tx, organizationId);
    const data = {
      bookingCutoffMinutes: input.bookingCutoffMinutes,
      cancellationCutoffMinutes: input.cancellationCutoffMinutes,
      cancellationPolicy: input.cancellationPolicy,
    };
    await tx.catalogSettings.upsert({
      where: { organizationId },
      create: {
        organizationId,
        bookingCutoffMinutes: input.bookingCutoffMinutes ?? DEFAULT_SETTINGS.bookingCutoffMinutes,
        cancellationCutoffMinutes: input.cancellationCutoffMinutes ?? DEFAULT_SETTINGS.cancellationCutoffMinutes,
        cancellationPolicy: data.cancellationPolicy ?? null,
      },
      update: data,
    });
    await audit(
      tx,
      orgCtx,
      'catalog_settings.updated',
      { type: 'organization', id: organizationId },
      {
        bookingCutoffMinutes: {
          from: before.bookingCutoffMinutes,
          to: input.bookingCutoffMinutes ?? before.bookingCutoffMinutes,
        },
        cancellationCutoffMinutes: {
          from: before.cancellationCutoffMinutes,
          to: input.cancellationCutoffMinutes ?? before.cancellationCutoffMinutes,
        },
      },
    );
  });
  return getCatalogSettings(orgCtx);
}
