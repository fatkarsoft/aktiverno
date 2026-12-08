import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { logger } from '@/infrastructure/logging/logger';
import { recordAudit } from '@/modules/audit';
import { lockActivity, type ActivityTimingChange } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type OrganizationContext, type Permission } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import {
  addDays,
  isDate,
  isTime,
  normalizeRule,
  occurrences,
  SESSION_HORIZON_DAYS,
  type ScheduleRule,
} from '../domain/schedule';

/**
 * Schedules and sessions of SESSION-mode activities (FR-SCH-01…03, SPR-005-T001). Sessions are generated from schedules
 * for a rolling horizon (`SESSION_HORIZON_DAYS`, owner decision: 3 months) and can be added manually, closed, reopened
 * or cancelled. Every write locks the activity row first (catalog `lockActivity`), so schedule edits, activity edits and
 * the background roll-forward serialize per activity. Sessions with booked seats are never removed or moved.
 */

const provider = (ctx: AuthenticatedContext, permission?: Permission) => authorizeForKind(ctx, 'PROVIDER', permission);

const date = z.string().refine(isDate, 'Expected a date YYYY-MM-DD');
const time = z.string().refine(isTime, 'Expected a time HH:mm');

export const scheduleSchema = z
  .object({
    name: z.string().trim().max(60).nullish(),
    validFrom: date,
    validTo: date.nullish(),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    startTimes: z.array(time).min(1).max(48),
  })
  .strict()
  .refine((s) => !s.validTo || s.validTo >= s.validFrom, { path: ['validTo'], message: 'validTo before validFrom' });
export type ScheduleInput = z.infer<typeof scheduleSchema>;

export const createSessionSchema = z
  .object({
    /** Wall time in the organization's time zone, `YYYY-MM-DDTHH:mm`. */
    startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    capacityCap: z.number().int().min(1).max(10_000).nullish(),
  })
  .strict();

export const updateSessionSchema = z
  .object({
    status: z.enum(['OPEN', 'CLOSED', 'CANCELLED']).optional(),
    capacityCap: z.number().int().min(1).max(10_000).nullable().optional(),
  })
  .strict()
  .refine((s) => s.status !== undefined || s.capacityCap !== undefined, 'Nothing to change');

export const sessionRangeSchema = z
  .object({ from: date, to: date })
  .refine((r) => r.from <= r.to && r.to <= addDays(r.from, 62), 'Range of at most 62 days');

export type ScheduleView = {
  id: string;
  name: string | null;
  validFrom: string;
  validTo: string | null;
  weekdays: number[];
  startTimes: string[];
};

export type SessionView = {
  id: string;
  /** Wall time in the organization's time zone. */
  start: string;
  startsAt: string;
  endsAt: string;
  capacityCap: number | null;
  /** The cap that applies: the session's own, else the activity's session capacity (null = only resources limit). */
  effectiveCap: number | null;
  bookedSeats: number;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
  scheduleId: string | null;
};

const toDate = (value: string) => new Date(`${value}T00:00:00Z`);
const fromDate = (value: Date) => value.toISOString().slice(0, 10);
const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);

const scheduleView = (row: {
  id: string;
  name: string | null;
  validFrom: Date;
  validTo: Date | null;
  weekdays: number[];
  startTimes: string[];
}): ScheduleView => ({
  id: row.id,
  name: row.name,
  validFrom: fromDate(row.validFrom),
  validTo: row.validTo ? fromDate(row.validTo) : null,
  weekdays: row.weekdays,
  startTimes: row.startTimes,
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
    ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: ctx.headers.get('user-agent'),
  });

/** Lock the activity and require a SESSION-mode activity with a duration (sessions need an end). */
async function lockSessionActivity(tx: TransactionClient, organizationId: string, activityId: string) {
  const activity = await lockActivity(tx, organizationId, activityId);
  if (activity.bookingMode !== 'SESSION') {
    throw new AppError('CONFLICT', 'Only activities sold in sessions have schedules and sessions.', {
      extensions: { reason: 'NOT_SESSION_MODE' },
    });
  }
  if (!activity.durationMinutes) {
    throw new AppError('CONFLICT', 'Set the session duration first.', { extensions: { reason: 'DURATION_MISSING' } });
  }
  return { ...activity, durationMinutes: activity.durationMinutes };
}

/**
 * Bring an activity's future plan-generated sessions in line with all its plans up to the horizon. Several plans may
 * produce the same start; one session serves them all (unique per activity and start), owned by one of them.
 * - A session whose owning plan still produces it is kept as is (identity, cap and status preserved).
 * - A session still produced by another plan is handed over to that plan.
 * - A future OPEN session without bookings that no plan produces any more is removed. Closed, cancelled or booked
 *   sessions stay (an operator decision or a customer depends on them); stand-alone sessions are never touched.
 * - Missing starts are created. Runs inside the activity lock.
 */
async function syncActivity(
  tx: TransactionClient,
  organizationId: string,
  activityId: string,
  durationMinutes: number,
  plans: { id: string; rule: ScheduleRule }[],
) {
  const now = new Date();
  const from = today();
  const to = addDays(from, SESSION_HORIZON_DAYS);
  const producedBy = new Map<string, Set<number>>();
  const desired = new Map<number, { startsAt: Date; planId: string }>();
  for (const plan of plans) {
    const starts = new Set<number>();
    for (const wall of occurrences(plan.rule, from, to)) {
      const startsAt = wallTimeToUtc(wall, TIME_ZONE);
      if (!startsAt || startsAt <= now) continue;
      starts.add(startsAt.getTime());
      if (!desired.has(startsAt.getTime())) desired.set(startsAt.getTime(), { startsAt, planId: plan.id });
    }
    producedBy.set(plan.id, starts);
  }
  const existing = await tx.activitySession.findMany({
    where: { organizationId, activityId, startsAt: { gt: now } },
    select: {
      id: true,
      startsAt: true,
      status: true,
      scheduleId: true,
      _count: { select: { bookings: true, bookingChanges: true } },
    },
  });
  const stale: string[] = [];
  let reassigned = 0;
  for (const session of existing) {
    if (session.scheduleId === null) continue;
    const time = session.startsAt.getTime();
    if (producedBy.get(session.scheduleId)?.has(time)) continue;
    const owner = desired.get(time);
    if (owner) {
      await tx.activitySession.update({ where: { id: session.id }, data: { scheduleId: owner.planId } });
      reassigned++;
    } else if (session.status === 'OPEN' && session._count.bookings === 0 && session._count.bookingChanges === 0) {
      // Any booking or change request row (even a closed one) keeps the session: they reference it (history).
      stale.push(session.id);
    }
  }
  if (stale.length > 0) await tx.activitySession.deleteMany({ where: { id: { in: stale } } });
  const taken = new Set(existing.map((s) => s.startsAt.getTime()));
  const result = await tx.activitySession.createMany({
    data: [...desired.values()]
      .filter((d) => !taken.has(d.startsAt.getTime()))
      .map(({ startsAt, planId }) => ({
        id: uuidv7(),
        organizationId,
        activityId,
        scheduleId: planId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMinutes * 60_000),
      })),
    skipDuplicates: true,
  });
  return { created: result.count, removed: stale.length, reassigned };
}

/** All plans of an activity (oldest first: the oldest producing plan owns a shared session). */
const plansOf = async (tx: TransactionClient, organizationId: string, activityId: string, except?: string) =>
  (
    await tx.schedule.findMany({
      where: { organizationId, activityId, ...(except ? { id: { not: except } } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
  ).map((row) => ({ id: row.id, rule: ruleOf(row) }));

const ruleOf = (row: { validFrom: Date; validTo: Date | null; weekdays: number[]; startTimes: string[] }) => ({
  validFrom: fromDate(row.validFrom),
  validTo: row.validTo ? fromDate(row.validTo) : null,
  weekdays: row.weekdays,
  startTimes: row.startTimes,
});

/* ---------- schedules ---------- */

export async function listSchedules(ctx: AuthenticatedContext, activityId: string): Promise<ScheduleView[]> {
  const orgCtx = await provider(ctx);
  const rows = await db().schedule.findMany({
    where: { activityId, organizationId: orgCtx.organization.organizationId },
    orderBy: [{ validFrom: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(scheduleView);
}

export async function createSchedule(ctx: AuthenticatedContext, activityId: string, input: ScheduleInput) {
  const orgCtx = await provider(ctx, 'schedule:manage');
  const organizationId = orgCtx.organization.organizationId;
  const rule = normalizeRule({ ...input, validTo: input.validTo ?? null });
  return inTransaction(async (tx) => {
    const activity = await lockSessionActivity(tx, organizationId, activityId);
    const row = await tx.schedule.create({
      data: {
        id: uuidv7(),
        organizationId,
        activityId,
        name: input.name ?? null,
        validFrom: toDate(rule.validFrom),
        validTo: rule.validTo ? toDate(rule.validTo) : null,
        weekdays: rule.weekdays,
        startTimes: rule.startTimes,
      },
    });
    const sync = await syncActivity(
      tx,
      organizationId,
      activityId,
      activity.durationMinutes,
      await plansOf(tx, organizationId, activityId),
    );
    await audit(tx, orgCtx, 'schedule.created', { type: 'schedule', id: row.id }, { activityId, ...rule, ...sync });
    return { schedule: scheduleView(row), ...sync };
  });
}

export async function updateSchedule(ctx: AuthenticatedContext, scheduleId: string, input: ScheduleInput) {
  const orgCtx = await provider(ctx, 'schedule:manage');
  const organizationId = orgCtx.organization.organizationId;
  const rule = normalizeRule({ ...input, validTo: input.validTo ?? null });
  const found = await db().schedule.findFirst({
    where: { id: scheduleId, organizationId },
    select: { activityId: true },
  });
  if (!found) throw new AppError('NOT_FOUND', 'Schedule not found.');
  return inTransaction(async (tx) => {
    const activity = await lockSessionActivity(tx, organizationId, found.activityId);
    const before = await tx.schedule.findFirst({ where: { id: scheduleId, organizationId } });
    if (!before) throw new AppError('NOT_FOUND', 'Schedule not found.');
    const row = await tx.schedule.update({
      where: { id: scheduleId },
      data: {
        name: input.name ?? null,
        validFrom: toDate(rule.validFrom),
        validTo: rule.validTo ? toDate(rule.validTo) : null,
        weekdays: rule.weekdays,
        startTimes: rule.startTimes,
      },
    });
    const sync = await syncActivity(
      tx,
      organizationId,
      found.activityId,
      activity.durationMinutes,
      await plansOf(tx, organizationId, found.activityId),
    );
    await audit(
      tx,
      orgCtx,
      'schedule.updated',
      { type: 'schedule', id: scheduleId },
      { from: ruleOf(before), to: rule, ...sync },
    );
    return { schedule: scheduleView(row), ...sync };
  });
}

/** Delete a schedule: its future OPEN sessions without bookings go; others stay as stand-alone sessions. */
export async function deleteSchedule(ctx: AuthenticatedContext, scheduleId: string) {
  const orgCtx = await provider(ctx, 'schedule:manage');
  const organizationId = orgCtx.organization.organizationId;
  const found = await db().schedule.findFirst({
    where: { id: scheduleId, organizationId },
    select: { activityId: true },
  });
  if (!found) throw new AppError('NOT_FOUND', 'Schedule not found.');
  return inTransaction(async (tx) => {
    const activity = await lockActivity(tx, organizationId, found.activityId);
    const before = await tx.schedule.findFirst({ where: { id: scheduleId, organizationId } });
    if (!before) throw new AppError('NOT_FOUND', 'Schedule not found.');
    // Reconcile against the remaining plans before the row goes (its sessions are then still recognizable).
    const sync = await syncActivity(
      tx,
      organizationId,
      found.activityId,
      activity.durationMinutes ?? 60,
      await plansOf(tx, organizationId, found.activityId, scheduleId),
    );
    await tx.schedule.delete({ where: { id: scheduleId } });
    await audit(tx, orgCtx, 'schedule.deleted', { type: 'schedule', id: scheduleId }, { ...ruleOf(before), ...sync });
    return { removed: sync.removed };
  });
}

/* ---------- sessions ---------- */

/** The activity's own session capacity (read without the lock; 404 for other organizations' activities). */
async function activitySessionCapacity(organizationId: string, activityId: string): Promise<number | null> {
  const rows = await db().$queryRaw<{ session_capacity: number | null }[]>(
    Prisma.sql`SELECT session_capacity FROM activity WHERE id = ${activityId}::uuid AND organization_id = ${organizationId}`,
  );
  if (!rows[0]) throw new AppError('NOT_FOUND', 'Activity not found.');
  return rows[0].session_capacity;
}

const sessionView = (
  row: {
    id: string;
    startsAt: Date;
    endsAt: Date;
    capacityCap: number | null;
    bookedSeats: number;
    status: 'OPEN' | 'CLOSED' | 'CANCELLED';
    scheduleId: string | null;
  },
  activityCap: number | null,
): SessionView => ({
  id: row.id,
  start: utcToWallTime(row.startsAt, TIME_ZONE),
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  capacityCap: row.capacityCap,
  effectiveCap: row.capacityCap ?? activityCap,
  bookedSeats: row.bookedSeats,
  status: row.status,
  scheduleId: row.scheduleId,
});

/** Sessions of an activity whose start falls on the given calendar days (organization time zone). */
export async function listSessions(
  ctx: AuthenticatedContext,
  activityId: string,
  range: z.infer<typeof sessionRangeSchema>,
): Promise<SessionView[]> {
  const orgCtx = await provider(ctx);
  const organizationId = orgCtx.organization.organizationId;
  const activityCap = await activitySessionCapacity(organizationId, activityId);
  const from = wallTimeToUtc(`${range.from}T00:00`, TIME_ZONE)!;
  const to = wallTimeToUtc(`${addDays(range.to, 1)}T00:00`, TIME_ZONE)!;
  const rows = await db().activitySession.findMany({
    where: { organizationId, activityId, startsAt: { gte: from, lt: to } },
    orderBy: { startsAt: 'asc' },
  });
  return rows.map((row) => sessionView(row, activityCap));
}

/** Add a stand-alone session (FR-SCH-02), e.g. an extra departure on a busy day. */
export async function createSession(
  ctx: AuthenticatedContext,
  activityId: string,
  input: z.infer<typeof createSessionSchema>,
) {
  const orgCtx = await provider(ctx, 'schedule:manage');
  const organizationId = orgCtx.organization.organizationId;
  const startsAt = wallTimeToUtc(input.startsAt, TIME_ZONE);
  if (!startsAt) {
    throw new AppError('VALIDATION_FAILED', 'Invalid start.', { errors: [{ pointer: '/startsAt', code: 'INVALID' }] });
  }
  if (startsAt <= new Date() || input.startsAt.slice(0, 10) > addDays(today(), SESSION_HORIZON_DAYS)) {
    throw new AppError('VALIDATION_FAILED', 'Sessions start in the future, within the booking horizon.', {
      errors: [{ pointer: '/startsAt', code: 'OUT_OF_RANGE' }],
      extensions: { reason: 'OUT_OF_RANGE' },
    });
  }
  return inTransaction(async (tx) => {
    const activity = await lockSessionActivity(tx, organizationId, activityId);
    const exists = await tx.activitySession.findUnique({
      where: { activityId_startsAt: { activityId, startsAt } },
      select: { id: true },
    });
    if (exists) {
      throw new AppError('CONFLICT', 'There is already a session at this time.', {
        extensions: { reason: 'SESSION_EXISTS', sessionId: exists.id },
      });
    }
    const row = await tx.activitySession.create({
      data: {
        id: uuidv7(),
        organizationId,
        activityId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + activity.durationMinutes * 60_000),
        capacityCap: input.capacityCap ?? null,
      },
    });
    await audit(tx, orgCtx, 'session.created', { type: 'session', id: row.id }, { activityId, start: input.startsAt });
    return sessionView(row, activity.sessionCapacity);
  });
}

const TRANSITIONS: Record<string, readonly string[]> = {
  OPEN: ['CLOSED', 'CANCELLED'],
  CLOSED: ['OPEN', 'CANCELLED'],
  CANCELLED: [],
};

/** Close/reopen/cancel a future session or change its cap (FR-SCH-03, BR-CAP-03/06). */
export async function updateSession(
  ctx: AuthenticatedContext,
  sessionId: string,
  input: z.infer<typeof updateSessionSchema>,
) {
  const orgCtx = await provider(ctx, 'schedule:manage');
  const organizationId = orgCtx.organization.organizationId;
  const found = await db().activitySession.findFirst({
    where: { id: sessionId, organizationId },
    select: { activityId: true },
  });
  if (!found) throw new AppError('NOT_FOUND', 'Session not found.');
  return inTransaction(async (tx) => {
    const activity = await lockActivity(tx, organizationId, found.activityId);
    await tx.$queryRaw(Prisma.sql`SELECT id FROM activity_session WHERE id = ${sessionId}::uuid FOR UPDATE`);
    const session = await tx.activitySession.findFirstOrThrow({ where: { id: sessionId, organizationId } });
    if (session.startsAt <= new Date()) {
      throw new AppError('CONFLICT', 'This session has already started.', {
        extensions: { reason: 'SESSION_STARTED' },
      });
    }
    const status = input.status ?? session.status;
    if (status !== session.status && !TRANSITIONS[session.status]!.includes(status)) {
      throw new AppError('CONFLICT', 'A cancelled session cannot be changed.', {
        extensions: { reason: 'SESSION_CANCELLED' },
      });
    }
    const activeBookings =
      (await tx.booking.count({ where: { sessionId, status: { in: ['PENDING', 'CONFIRMED'] } } })) +
      (await tx.bookingChange.count({ where: { sessionId, status: 'PENDING' } }));
    // Seats alone are not enough: bookings by resource count take no seats but still depend on the session.
    if (status === 'CANCELLED' && activeBookings > 0) {
      // Cancelling a session with bookings needs the bulk-cancel flow (BR-BKG-11, S8).
      throw new AppError('CONFLICT', 'This session has bookings.', { extensions: { reason: 'SESSION_HAS_BOOKINGS' } });
    }
    const capacityCap = input.capacityCap === undefined ? session.capacityCap : input.capacityCap;
    const effective = capacityCap ?? activity.sessionCapacity;
    if (effective !== null && effective < session.bookedSeats) {
      throw new AppError('CONFLICT', 'The cap would be below the seats already booked.', {
        extensions: { reason: 'CAPACITY_CONFLICT', bookedSeats: session.bookedSeats },
      });
    }
    const row = await tx.activitySession.update({
      where: { id: sessionId },
      data: { status, capacityCap, version: { increment: 1 } },
    });
    await audit(
      tx,
      orgCtx,
      status === 'CANCELLED' && session.status !== 'CANCELLED' ? 'session.cancelled' : 'session.updated',
      { type: 'session', id: sessionId },
      {
        ...(status !== session.status ? { status: { from: session.status, to: status } } : {}),
        ...(capacityCap !== session.capacityCap ? { capacityCap: { from: session.capacityCap, to: capacityCap } } : {}),
      },
    );
    return sessionView(row, activity.sessionCapacity);
  });
}

/* ---------- integration with the activity lifecycle ---------- */

/**
 * Called by `editActivity` inside the activity update transaction: a new duration moves the end of future sessions
 * without bookings; leaving SESSION mode (drafts only) removes the schedules and those sessions.
 */
export async function onActivityTimingChanged(tx: TransactionClient, change: ActivityTimingChange) {
  const { organizationId, activityId, before, after } = change;
  // Sessions that bookings refer to (even cancelled ones) stay; only untouched future sessions are removed.
  const future = {
    organizationId,
    activityId,
    startsAt: { gt: new Date() },
    bookings: { none: {} },
    bookingChanges: { none: {} },
  };
  if (after.bookingMode !== 'SESSION' && before.bookingMode === 'SESSION') {
    await tx.activitySession.deleteMany({ where: future });
    await tx.schedule.deleteMany({ where: { organizationId, activityId } });
    return;
  }
  if (after.bookingMode === 'SESSION' && after.durationMinutes && after.durationMinutes !== before.durationMinutes) {
    await tx.$executeRaw(Prisma.sql`
      UPDATE activity_session SET ends_at = starts_at + make_interval(mins => ${after.durationMinutes}::int),
             version = version + 1, updated_at = now()
      WHERE organization_id = ${organizationId} AND activity_id = ${activityId}::uuid
        AND starts_at > now()
        AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.session_id = activity_session.id AND b.status IN ('PENDING', 'CONFIRMED'))
        AND NOT EXISTS (SELECT 1 FROM booking_change c WHERE c.session_id = activity_session.id AND c.status = 'PENDING')`);
  }
}

/**
 * Background roll-forward (worker): extend every schedule to the horizon as days pass. Each activity in its own
 * transaction under the activity lock; archived activities and non-session activities are skipped.
 */
export async function rollSessionsForward(): Promise<{ activities: number; created: number }> {
  const activities = await db().schedule.findMany({
    distinct: ['organizationId', 'activityId'],
    select: { organizationId: true, activityId: true },
  });
  let created = 0;
  for (const { organizationId, activityId } of activities) {
    try {
      created += await inTransaction(async (tx) => {
        const activity = await lockActivity(tx, organizationId, activityId);
        if (activity.status === 'ARCHIVED' || activity.bookingMode !== 'SESSION' || !activity.durationMinutes) return 0;
        const sync = await syncActivity(
          tx,
          organizationId,
          activityId,
          activity.durationMinutes,
          await plansOf(tx, organizationId, activityId),
        );
        return sync.created;
      });
    } catch (error) {
      logger.error({ event: 'sessions.roll_failed', activityId, err: error }, 'session roll-forward failed');
    }
  }
  return { activities: activities.length, created };
}
