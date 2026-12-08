import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import {
  listActivities,
  priceTableInTx,
  readActivityForBooking,
  resolvePrice,
  type ActivityView,
} from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind, type OrganizationContext } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { CURRENCY, TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { freeUnits, occupancy, rentalIssues } from '../domain/availability';
import { bookingReference, participantsOf, participantsWithinLimits, seatsOf, unitsNeeded } from '../domain/booking';
import { addDays, isoWeekday, SESSION_HORIZON_DAYS } from '../domain/schedule';
import { busyWindows, lockPools } from './busy';

/**
 * Bookings (UI: "randevu", FR-BKG, SPR-006). The core invariant (BR-CAP-01) is enforced here, in one transaction:
 * activity share-locked → session row locked → required pool rows locked (stable order) → free units recomputed from
 * unavailability and active allocations → booking, lines, allocations and session seats written → audit.
 * PostgreSQL is the only source of truth; nothing is cached or pre-reserved elsewhere (ADR-0004).
 * Direct bookings by the provider's staff are CONFIRMED (owner decision 2026-12-08); agency bookings follow in S7.
 */

const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const slotFields = {
  activityId: z.uuid(),
  /** SESSION mode. */
  sessionId: z.uuid().optional(),
  /** RENTAL mode: wall times in Europe/Istanbul. */
  start: z.string().regex(WALL).optional(),
  end: z.string().regex(WALL).optional(),
  /** Activities booked by people. */
  lines: z
    .array(
      z
        .object({ categoryCode: z.string().trim().min(1).max(20), quantity: z.number().int().min(1).max(1000) })
        .strict(),
    )
    .max(20)
    .optional(),
  /** Activities booked by resource count. */
  units: z.number().int().min(1).max(1000).optional(),
};

export const quoteSchema = z.object(slotFields).strict();

export const createBookingSchema = z
  .object({
    ...slotFields,
    leadGuestName: z.string().trim().min(2).max(120),
    leadGuestPhone: z
      .string()
      .trim()
      .min(5)
      .max(40)
      .regex(/^[+0-9 ()-]+$/),
    participants: z.number().int().min(1).max(10_000).optional(),
    pickupInfo: z.string().trim().max(500).nullish(),
    notes: z.string().trim().max(2000).nullish(),
    agencyReference: z.string().trim().max(60).nullish(),
    /** Manual total in kuruş; replaces the list price (`booking:update`, audited). */
    totalMinor: z.number().int().min(0).max(1_000_000_000).nullish(),
  })
  .strict();

export const cancelBookingSchema = z.object({ reason: z.string().trim().min(2).max(500) }).strict();

export const bookingListSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']).optional(),
  activityId: z.uuid().optional(),
});

export type QuoteLine = {
  categoryCode: string | null;
  categoryName: string | null;
  quantity: number;
  unitPriceMinor: number;
};
export type Quote = {
  start: string;
  end: string;
  seats: number;
  units: number;
  participants: number;
  lines: QuoteLine[];
  currency: string;
  listTotalMinor: number;
};

export type BookingView = {
  id: string;
  reference: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  activityId: string;
  activityName: string;
  sessionId: string | null;
  start: string;
  end: string;
  seats: number;
  units: number;
  participants: number;
  leadGuestName: string;
  leadGuestPhone: string;
  pickupInfo: string | null;
  notes: string | null;
  agencyReference: string | null;
  currency: string;
  listTotalMinor: number;
  totalMinor: number;
  priceOverridden: boolean;
  lines: QuoteLine[];
  createdAt: string;
  cancelReason: string | null;
  cancelledAt: string | null;
};

const bookingError = (
  code: 'CONFLICT' | 'CAPACITY_EXCEEDED' | 'CUTOFF_PASSED' | 'SESSION_NOT_BOOKABLE',
  message: string,
  reason: string,
  extra: Record<string, unknown> = {},
) => new AppError(code, message, { extensions: { reason, ...extra } });
const invalid = (pointer: string, code: string, message: string) =>
  new AppError('VALIDATION_FAILED', message, { errors: [{ pointer, code }], extensions: { reason: code } });

type SlotInput = z.infer<typeof quoteSchema>;

/**
 * Validate the requested slot and amounts against the activity, lock what has to be locked and compute everything a
 * booking needs. Throws domain errors; never writes.
 */
async function plan(tx: TransactionClient, organizationId: string, input: SlotInput) {
  const activity = await readActivityForBooking(tx, organizationId, input.activityId);
  if (activity.status !== 'ACTIVE') {
    throw bookingError('CONFLICT', 'This activity is not on sale.', 'ACTIVITY_NOT_ACTIVE');
  }
  const byPeople = activity.bookingUnit === 'PARTICIPANT';

  // What is booked: participant lines (snapshot of category names and weights) or a resource count.
  let lines: { categoryCode: string | null; categoryName: string | null; quantity: number; capacityWeight: number }[];
  if (byPeople) {
    if (!input.lines?.length || input.units !== undefined)
      throw invalid('/lines', 'LINES_REQUIRED', 'Choose participants.');
    const seen = new Set<string>();
    lines = input.lines.map((line, index) => {
      const code = line.categoryCode.toUpperCase();
      const category = activity.categories.find((c) => c.code === code);
      if (!category || seen.has(code))
        throw invalid(`/lines/${index}/categoryCode`, 'UNKNOWN_CATEGORY', 'Unknown participant type.');
      seen.add(code);
      return {
        categoryCode: code,
        categoryName: category.name,
        quantity: line.quantity,
        capacityWeight: category.capacityWeight,
      };
    });
  } else {
    if (!input.units || input.lines !== undefined)
      throw invalid('/units', 'UNITS_REQUIRED', 'Choose how many to book.');
    lines = [{ categoryCode: null, categoryName: null, quantity: input.units, capacityWeight: 0 }];
  }
  const seats = byPeople ? seatsOf(lines) : 0;
  const units = byPeople ? 0 : input.units!;
  const participants = byPeople ? participantsOf(lines) : 0;
  if (
    byPeople &&
    !participantsWithinLimits(participants, activity.minParticipants, activity.maxParticipantsPerBooking)
  ) {
    throw invalid('/lines', 'PARTICIPANTS_OUT_OF_RANGE', 'The number of participants is outside the limits.');
  }

  // When: a session (locked: its seats change) or a rental range checked against the rules.
  const latest = Date.now() + activity.effectiveBookingCutoffMinutes * 60_000;
  let startsAt: Date;
  let endsAt: Date;
  let session: { id: string; capacityCap: number | null; bookedSeats: number } | null = null;
  if (activity.bookingMode === 'SESSION') {
    if (!input.sessionId || input.start || input.end) throw invalid('/sessionId', 'SESSION_REQUIRED', 'Choose a time.');
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity_session WHERE id = ${input.sessionId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const row = await tx.activitySession.findFirst({
      where: { id: input.sessionId, organizationId, activityId: activity.id },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Session not found.');
    if (row.status !== 'OPEN')
      throw bookingError('SESSION_NOT_BOOKABLE', 'This time is not open for booking.', 'SESSION_NOT_OPEN');
    if (row.startsAt.getTime() <= latest)
      throw bookingError('CUTOFF_PASSED', 'Booking for this time has closed.', 'CUTOFF_PASSED');
    const cap = row.capacityCap ?? activity.sessionCapacity;
    if (byPeople && cap !== null && row.bookedSeats + seats > cap) {
      throw bookingError('CAPACITY_EXCEEDED', 'Not enough places left at this time.', 'CAPACITY_EXCEEDED', {
        remaining: Math.max(0, cap - row.bookedSeats),
      });
    }
    startsAt = row.startsAt;
    endsAt = row.endsAt;
    session = row;
  } else {
    if (!input.start || !input.end || input.sessionId)
      throw invalid('/start', 'RANGE_REQUIRED', 'Choose start and end.');
    const start = wallTimeToUtc(input.start, TIME_ZONE);
    const end = wallTimeToUtc(input.end, TIME_ZONE);
    if (!start || !end || end <= start) throw invalid('/end', 'RANGE_INVALID', 'Invalid time range.');
    const issues = rentalIssues(
      {
        minMinutes: activity.rentalMinMinutes,
        maxMinutes: activity.rentalMaxMinutes,
        stepMinutes: activity.rentalStepMinutes,
        openingHours: activity.openingHours,
      },
      input.start,
      input.end,
      isoWeekday(input.start.slice(0, 10)),
    );
    if (issues.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'This time range cannot be rented.', {
        errors: [{ pointer: '/start', code: issues[0]! }],
        extensions: { reason: 'RENTAL_RULES', issues },
      });
    }
    if (start.getTime() <= latest)
      throw bookingError('CUTOFF_PASSED', 'Booking for this time has closed.', 'CUTOFF_PASSED');
    if (input.start.slice(0, 10) > addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), SESSION_HORIZON_DAYS)) {
      throw invalid('/start', 'BEYOND_HORIZON', 'Too far ahead.');
    }
    startsAt = start;
    endsAt = end;
  }

  // Resources: lock the required pools, recount what is free over the occupied range, compute allocations.
  const range = occupancy(startsAt.getTime(), endsAt.getTime(), activity.preparationMinutes, activity.bufferMinutes);
  const requirements = await tx.activityResourceRequirement.findMany({
    where: { organizationId, activityId: activity.id },
  });
  const pools = new Map(
    (
      await lockPools(
        tx,
        organizationId,
        requirements.map((r) => r.poolId),
      )
    ).map((p) => [p.id, p]),
  );
  const busy = await busyWindows(tx, organizationId, [...pools.keys()], new Date(range.start), new Date(range.end));
  const allocations: { poolId: string; quantity: number }[] = [];
  for (const r of requirements) {
    const needed = unitsNeeded(r, { seats, units });
    if (needed === 0) continue;
    const pool = pools.get(r.poolId);
    const free = pool && !pool.archivedAt ? freeUnits(pool.quantity, busy.get(r.poolId) ?? [], range) : 0;
    if (needed > free) {
      throw bookingError('CAPACITY_EXCEEDED', 'Not enough resources are free for this time.', 'CAPACITY_EXCEEDED', {
        poolId: r.poolId,
        needed,
        free,
      });
    }
    allocations.push({ poolId: r.poolId, quantity: needed });
  }

  // Prices of the booked day (seasons apply by the start's calendar day in the organization's time zone).
  const table = await priceTableInTx(tx, organizationId, activity.id);
  const day = utcToWallTime(startsAt, TIME_ZONE).slice(0, 10);
  const priced = lines.map((line) => {
    const unitPriceMinor = resolvePrice(table, line.categoryCode, day);
    if (unitPriceMinor === null) {
      throw bookingError('CONFLICT', 'No price has been set for this booking.', 'PRICE_MISSING', {
        categoryCode: line.categoryCode,
      });
    }
    return { ...line, unitPriceMinor };
  });
  const listTotalMinor = priced.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0);
  return {
    activity,
    session,
    startsAt,
    endsAt,
    range,
    seats,
    units,
    participants,
    lines: priced,
    allocations,
    listTotalMinor,
  };
}

const quoteOf = (p: Awaited<ReturnType<typeof plan>>): Quote => ({
  start: utcToWallTime(p.startsAt, TIME_ZONE),
  end: utcToWallTime(p.endsAt, TIME_ZONE),
  seats: p.seats,
  units: p.units,
  participants: p.participants,
  lines: p.lines.map(({ categoryCode, categoryName, quantity, unitPriceMinor }) => ({
    categoryCode,
    categoryName,
    quantity,
    unitPriceMinor,
  })),
  currency: CURRENCY,
  listTotalMinor: p.listTotalMinor,
});

class RollbackWith<T> extends Error {
  constructor(readonly value: T) {
    super('rollback');
  }
}

/** Price and feasibility of a booking right now, without booking (locks are taken and released at once). */
export async function quoteBooking(ctx: AuthenticatedContext, input: SlotInput): Promise<Quote> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:create');
  try {
    await inTransaction(async (tx) => {
      throw new RollbackWith(quoteOf(await plan(tx, orgCtx.organization.organizationId, input)));
    });
  } catch (error) {
    if (error instanceof RollbackWith) return error.value as Quote;
    throw error;
  }
  throw new Error('unreachable');
}

const hashOf = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

/**
 * Create a confirmed booking entered by the provider's staff (`booking:create`; a manual total needs `booking:update`).
 * With an `Idempotency-Key`, a retry of the same request returns the same booking; a different request with that key
 * is refused (422 IDEMPOTENCY_KEY_REUSED).
 */
export async function createDirectBooking(
  ctx: AuthenticatedContext,
  input: z.infer<typeof createBookingSchema>,
  idempotencyKey?: string,
): Promise<{ booking: BookingView; replayed: boolean }> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:create');
  const organizationId = orgCtx.organization.organizationId;
  if (input.totalMinor != null && !orgCtx.permissions.includes('booking:update')) {
    throw new AppError('FORBIDDEN', 'You may not change the price.', { extensions: { permission: 'booking:update' } });
  }
  const requestHash = hashOf(input);
  if (idempotencyKey) {
    const replay = await replayOf(orgCtx, idempotencyKey, requestHash);
    if (replay) return { booking: replay, replayed: true };
  }
  try {
    const id = await inTransaction(async (tx) => {
      const p = await plan(tx, organizationId, input);
      const bookingId = uuidv7();
      const totalMinor = input.totalMinor ?? p.listTotalMinor;
      await tx.booking.create({
        data: {
          id: bookingId,
          reference: bookingReference((n) => randomBytes(n)),
          organizationId,
          activityId: p.activity.id,
          sessionId: p.session?.id ?? null,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          status: 'CONFIRMED',
          seats: p.seats,
          units: p.units,
          participants: p.participants || (input.participants ?? 0),
          leadGuestName: input.leadGuestName,
          leadGuestPhone: input.leadGuestPhone,
          pickupInfo: input.pickupInfo ?? null,
          notes: input.notes ?? null,
          agencyReference: input.agencyReference ?? null,
          currency: CURRENCY,
          listTotalMinor: p.listTotalMinor,
          totalMinor,
          createdByUserId: ctx.user.id,
          idempotencyKey: idempotencyKey ?? null,
          requestHash: idempotencyKey ? requestHash : null,
          lines: {
            create: p.lines.map((l) => ({
              id: uuidv7(),
              categoryCode: l.categoryCode,
              categoryName: l.categoryName,
              quantity: l.quantity,
              capacityWeight: l.capacityWeight,
              unitPriceMinor: l.unitPriceMinor,
            })),
          },
          allocations: {
            create: p.allocations.map((a) => ({
              id: uuidv7(),
              organizationId,
              poolId: a.poolId,
              quantity: a.quantity,
              startsAt: new Date(p.range.start),
              endsAt: new Date(p.range.end),
            })),
          },
        },
      });
      if (p.session && p.seats > 0) {
        await tx.activitySession.update({ where: { id: p.session.id }, data: { bookedSeats: { increment: p.seats } } });
      }
      await audit(tx, orgCtx, 'booking.created', bookingId, {
        activityId: p.activity.id,
        start: utcToWallTime(p.startsAt, TIME_ZONE),
        seats: p.seats,
        units: p.units,
        listTotalMinor: p.listTotalMinor,
        totalMinor,
        ...(input.totalMinor != null ? { priceOverridden: true } : {}),
      });
      return bookingId;
    });
    return { booking: await getBooking(orgCtx, id), replayed: false };
  } catch (error) {
    // A concurrent request with the same key won the race: answer like a retry.
    if (idempotencyKey && isUniqueViolation(error, 'idempotency_key')) {
      const replay = await replayOf(orgCtx, idempotencyKey, requestHash);
      if (replay) return { booking: replay, replayed: true };
    }
    throw error;
  }
}

const isUniqueViolation = (error: unknown, field: string) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'P2002' &&
  JSON.stringify((error as { meta?: unknown }).meta ?? '').includes(field);

async function replayOf(orgCtx: OrganizationContext, key: string, requestHash: string) {
  const existing = await db().booking.findUnique({
    where: {
      organizationId_idempotencyKey: { organizationId: orgCtx.organization.organizationId, idempotencyKey: key },
    },
    select: { id: true, requestHash: true },
  });
  if (!existing) return null;
  if (existing.requestHash !== requestHash) {
    throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was used for a different request.');
  }
  return getBooking(orgCtx, existing.id);
}

/** Cancel a booking (`booking:cancel`): resources and seats are released at once (BR-BKG-07). */
export async function cancelBooking(
  ctx: AuthenticatedContext,
  bookingId: string,
  reason: string,
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:cancel');
  const organizationId = orgCtx.organization.organizationId;
  await inTransaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM booking WHERE id = ${bookingId}::uuid AND organization_id = ${organizationId} FOR UPDATE`,
    );
    const booking = await tx.booking.findFirst({ where: { id: bookingId, organizationId } });
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING') {
      throw new AppError('INVALID_STATE_TRANSITION', 'This booking cannot be cancelled.', {
        extensions: { reason: 'NOT_CANCELLABLE', status: booking.status },
      });
    }
    if (booking.endsAt <= new Date()) {
      throw new AppError('INVALID_STATE_TRANSITION', 'This booking is already over.', {
        extensions: { reason: 'BOOKING_ENDED' },
      });
    }
    const now = new Date();
    await tx.resourceAllocation.updateMany({ where: { bookingId, releasedAt: null }, data: { releasedAt: now } });
    if (booking.sessionId && booking.seats > 0) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM activity_session WHERE id = ${booking.sessionId}::uuid FOR UPDATE`);
      await tx.activitySession.update({
        where: { id: booking.sessionId },
        data: { bookedSeats: { decrement: booking.seats } },
      });
    }
    await tx.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED', cancelReason: reason, cancelledAt: now, version: { increment: 1 } },
    });
    await audit(tx, orgCtx, 'booking.cancelled', bookingId, { from: booking.status, reason });
  });
  return getBooking(orgCtx, bookingId);
}

/* ---------- reads ---------- */

const bookingInclude = { lines: { orderBy: { id: 'asc' } } } as const;
type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

const toView = (row: BookingRow, activityName: string): BookingView => ({
  id: row.id,
  reference: row.reference,
  status: row.status,
  activityId: row.activityId,
  activityName,
  sessionId: row.sessionId,
  start: utcToWallTime(row.startsAt, TIME_ZONE),
  end: utcToWallTime(row.endsAt, TIME_ZONE),
  seats: row.seats,
  units: row.units,
  participants: row.participants,
  leadGuestName: row.leadGuestName,
  leadGuestPhone: row.leadGuestPhone,
  pickupInfo: row.pickupInfo,
  notes: row.notes,
  agencyReference: row.agencyReference,
  currency: row.currency,
  listTotalMinor: row.listTotalMinor,
  totalMinor: row.totalMinor,
  priceOverridden: row.totalMinor !== row.listTotalMinor,
  lines: row.lines.map((l) => ({
    categoryCode: l.categoryCode,
    categoryName: l.categoryName,
    quantity: l.quantity,
    unitPriceMinor: l.unitPriceMinor,
  })),
  createdAt: row.createdAt.toISOString(),
  cancelReason: row.cancelReason,
  cancelledAt: row.cancelledAt?.toISOString() ?? null,
});

const namesOf = async (orgCtx: OrganizationContext) =>
  new Map((await listActivities(orgCtx)).map((a: ActivityView) => [a.id, a.name]));

export async function getBooking(ctx: AuthenticatedContext, bookingId: string): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:read');
  const row = await db().booking.findFirst({
    where: { id: bookingId, organizationId: orgCtx.organization.organizationId },
    include: bookingInclude,
  });
  if (!row) throw new AppError('NOT_FOUND', 'Booking not found.');
  return toView(row, (await namesOf(orgCtx)).get(row.activityId) ?? '—');
}

/** Bookings starting on the given days (organization time zone), soonest first. */
export async function listBookings(
  ctx: AuthenticatedContext,
  query: z.infer<typeof bookingListSchema>,
): Promise<BookingView[]> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:read');
  if (query.to < query.from || query.to > addDays(query.from, 92)) {
    throw invalid('/to', 'RANGE_INVALID', 'Choose a range of at most 3 months.');
  }
  const from = wallTimeToUtc(`${query.from}T00:00`, TIME_ZONE)!;
  const to = wallTimeToUtc(`${addDays(query.to, 1)}T00:00`, TIME_ZONE)!;
  const rows = await db().booking.findMany({
    where: {
      organizationId: orgCtx.organization.organizationId,
      startsAt: { gte: from, lt: to },
      ...(query.status ? { status: query.status } : {}),
      ...(query.activityId ? { activityId: query.activityId } : {}),
    },
    include: bookingInclude,
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: 1000,
  });
  const names = await namesOf(orgCtx);
  return rows.map((row) => toView(row, names.get(row.activityId) ?? '—'));
}

const audit = (
  tx: TransactionClient,
  ctx: OrganizationContext,
  action: string,
  id: string,
  changes: Record<string, unknown>,
) =>
  recordAudit(tx, {
    actor: { type: 'USER', userId: ctx.user.id },
    organizationId: ctx.organization.organizationId,
    action,
    target: { type: 'booking', id },
    changes,
    requestId: ctx.requestId,
    ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    userAgent: ctx.headers.get('user-agent'),
  });
