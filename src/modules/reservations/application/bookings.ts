import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import { activityNames, readActivityForBooking } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import {
  activeProvider,
  authorize,
  authorizeForKind,
  organizationNames,
  type OrganizationContext,
} from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { CURRENCY, TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { freeUnits, occupancy, rentalIssues } from '../domain/availability';
import {
  agencyMayCancel,
  bookingNumberOf,
  enteredPrice,
  holdExpiry,
  participantsOf,
  participantsWithinLimits,
  seatsOf,
  unitsNeeded,
} from '../domain/booking';
import { addDays, isoWeekday, SESSION_HORIZON_DAYS } from '../domain/schedule';
import { enqueueBookingEvents } from './booking-events';
import { busyWindows, lockPools } from './busy';

/**
 * Bookings (UI: "randevu", FR-BKG, SPR-006). The core invariant (BR-CAP-01) is enforced here, in one transaction:
 * activity share-locked → session row locked → required pool rows locked (stable order) → free units recomputed from
 * unavailability and active allocations → booking, lines, allocations and session seats written → audit.
 * PostgreSQL is the only source of truth; nothing is cached or pre-reserved elsewhere (ADR-0004).
 * Direct bookings by the provider's staff are CONFIRMED (owner decision 2026-12-08). Agency bookings (S7) start PENDING,
 * hold their capacity for 24 h (or until the cut-off) and are confirmed or rejected by the provider; the worker cancels
 * expired holds. Agencies see every active provider (ADR-0012) but only their own bookings.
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

/**
 * The price the provider enters (ADR-0014): per resource / per person and/or a total, in kuruş. Agencies never send
 * one; the provider sets it on its own bookings and when confirming an agency request.
 */
/** Largest total a booking can carry (10 million TL; `total_minor` is a PostgreSQL INTEGER). */
export const MAX_TOTAL_MINOR = 1_000_000_000;
export const priceFields = {
  unitPriceMinor: z.number().int().min(0).max(100_000_000).nullish(),
  totalMinor: z.number().int().min(0).max(MAX_TOTAL_MINOR).nullish(),
};
export const priceSchema = z.object(priceFields).strict();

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
    /** People: required for activities booked by resource count (e.g. 3 ATVs for 5 people); from the lines otherwise. */
    participants: z.number().int().min(1).max(10_000).optional(),
    pickupInfo: z.string().trim().max(500).nullish(),
    notes: z.string().trim().max(2000).nullish(),
    agencyReference: z.string().trim().max(60).nullish(),
    ...priceFields,
  })
  .strict();

/** Agency booking request: as above, without a price — the provider prices it when confirming (ADR-0014). */
export const agencyBookingSchema = createBookingSchema.omit({ unitPriceMinor: true, totalMinor: true });

export const cancelBookingSchema = z.object({ reason: z.string().trim().min(2).max(500) }).strict();

export const bookingListSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']).optional(),
  /** `true`: leave out cancelled and no-show bookings (calendar default, S10). */
  activeOnly: z.enum(['true', 'false']).optional(),
  /** `true`: only bookings waiting for the provider — pending requests and confirmed bookings with a change request. */
  needsDecision: z.enum(['true', 'false']).optional(),
  activityId: z.uuid().optional(),
  /** Providers: bookings of one agency (`direct` = their own bookings). Agencies: bookings at one provider (S10). */
  partyId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  /** Booking number (exact, ADR-0015) or lead guest name (case-insensitive, contains; at least 2 letters). */
  q: z
    .string()
    .trim()
    .max(60)
    .refine((text) => text.length >= 2 || bookingNumberOf(text) !== null)
    .optional(),
  /** Opaque `nextCursor` of the previous page. */
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type QuoteLine = {
  categoryCode: string | null;
  categoryName: string | null;
  quantity: number;
};
/** Feasibility of a slot (times, seats, resources); no price (ADR-0014). */
export type Quote = {
  start: string;
  end: string;
  seats: number;
  units: number;
  participants: number;
  lines: QuoteLine[];
};

export type BookingView = {
  id: string;
  /** Booking number shown to people (ADR-0015). */
  number: number;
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
  /** Price per resource / per person as entered by the provider; null when only a total was entered. */
  unitPriceMinor: number | null;
  /** Null while an agency request waits for the provider (agencies see prices only once confirmed). */
  totalMinor: number | null;
  lines: QuoteLine[];
  createdAt: string;
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelSource: 'PROVIDER_CANCELLED' | 'PROVIDER_REJECTED' | 'AGENCY_CANCELLED' | 'HOLD_EXPIRED' | null;
  /** The provider that runs the activity. */
  providerId: string;
  providerName: string;
  /** The agency that made the booking; null for the provider's own bookings. */
  agencyId: string | null;
  agencyName: string | null;
  /** Pending bookings: when the hold lapses (wall time in the organization's time zone). */
  holdExpiresAt: string | null;
  /** Optimistic concurrency token for modifications (`expectedVersion`). */
  version: number;
  /** An agency's change request waiting for the provider (S8); the booking itself is unchanged until approved. */
  pendingChange: PendingChangeView | null;
};

export type PendingChangeView = {
  id: string;
  start: string;
  end: string;
  seats: number;
  units: number;
  participants: number;
  lines: QuoteLine[];
  holdExpiresAt: string;
  createdAt: string;
};

export type BookingPage = { data: BookingView[]; nextCursor: string | null };

export const bookingError = (
  code: 'CONFLICT' | 'CAPACITY_EXCEEDED' | 'CUTOFF_PASSED' | 'SESSION_NOT_BOOKABLE' | 'INVALID_STATE_TRANSITION',
  message: string,
  reason: string,
  extra: Record<string, unknown> = {},
) => new AppError(code, message, { extensions: { reason, ...extra } });
export const invalid = (pointer: string, code: string, message: string) =>
  new AppError('VALIDATION_FAILED', message, { errors: [{ pointer, code }], extensions: { reason: code } });

export type SlotInput = z.infer<typeof quoteSchema>;

/**
 * What a booking already holds, counted as available to its own change request (S8): its seats in a session and, when
 * the occupied range stays exactly the same, its units per pool. Anything else is held in addition until decided.
 */
export type Credit = {
  sessionId: string | null;
  seats: number;
  range: { start: number; end: number };
  perPool: Map<string, number>;
};

/**
 * Validate the requested slot and amounts against the activity, lock what has to be locked and compute everything a
 * booking needs. Throws domain errors; never writes. With a `credit`, only what exceeds it must be free (`heldSeats`,
 * `extraAllocations`).
 */
export async function plan(tx: TransactionClient, organizationId: string, input: SlotInput, credit?: Credit) {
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
    const own = credit?.sessionId === row.id ? credit.seats : 0;
    if (byPeople && cap !== null && row.bookedSeats - own + seats > cap) {
      throw bookingError('CAPACITY_EXCEEDED', 'Not enough places left at this time.', 'CAPACITY_EXCEEDED', {
        remaining: Math.max(0, cap - row.bookedSeats + own),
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
  const extraAllocations: { poolId: string; quantity: number }[] = [];
  const sameRange = credit !== undefined && credit.range.start === range.start && credit.range.end === range.end;
  for (const r of requirements) {
    const needed = unitsNeeded(r, { seats, units });
    if (needed === 0) continue;
    const pool = pools.get(r.poolId);
    const free = pool && !pool.archivedAt ? freeUnits(pool.quantity, busy.get(r.poolId) ?? [], range) : 0;
    const held = sameRange ? Math.min(needed, credit.perPool.get(r.poolId) ?? 0) : 0;
    if (needed - held > free) {
      throw bookingError('CAPACITY_EXCEEDED', 'Not enough resources are free for this time.', 'CAPACITY_EXCEEDED', {
        poolId: r.poolId,
        needed,
        free: free + held,
      });
    }
    allocations.push({ poolId: r.poolId, quantity: needed });
    if (needed > held) extraAllocations.push({ poolId: r.poolId, quantity: needed - held });
  }
  const heldSeats =
    session && seats > 0 ? Math.max(0, seats - (credit?.sessionId === session.id ? credit.seats : 0)) : 0;

  return {
    activity,
    session,
    startsAt,
    endsAt,
    range,
    seats,
    units,
    participants,
    lines,
    allocations,
    extraAllocations,
    heldSeats,
  };
}
export type Plan = Awaited<ReturnType<typeof plan>>;

export const quoteOf = (p: Plan): Quote => ({
  start: utcToWallTime(p.startsAt, TIME_ZONE),
  end: utcToWallTime(p.endsAt, TIME_ZONE),
  seats: p.seats,
  units: p.units,
  participants: p.participants,
  lines: p.lines.map(({ categoryCode, categoryName, quantity }) => ({ categoryCode, categoryName, quantity })),
});

export class RollbackWith<T> extends Error {
  constructor(readonly value: T) {
    super('rollback');
  }
}

/** Feasibility of a booking right now, without booking (locks are taken and released at once). */
async function quoteAt(providerId: string, forAgency: boolean, input: SlotInput): Promise<Quote> {
  try {
    await inTransaction(async (tx) => {
      if (forAgency) await activeProvider(providerId, tx);
      throw new RollbackWith(quoteOf(await plan(tx, providerId, input)));
    });
  } catch (error) {
    if (error instanceof RollbackWith) return error.value as Quote;
    throw error;
  }
  throw new Error('unreachable');
}

/** Quote for the provider's own staff (`booking:create`). */
export async function quoteBooking(ctx: AuthenticatedContext, input: SlotInput): Promise<Quote> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:create');
  return quoteAt(orgCtx.organization.organizationId, false, input);
}

/** Quote for an agency booking at an active provider (`booking:create`, agencies only). */
export async function quoteAgencyBooking(
  ctx: AuthenticatedContext,
  providerId: string,
  input: SlotInput,
): Promise<Quote> {
  await authorizeForKind(ctx, 'AGENCY', 'booking:create');
  return quoteAt(providerId, true, input);
}

const hashOf = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

type Party = { orgCtx: OrganizationContext; providerId: string; agencyId: string | null };
type CreateInput = z.infer<typeof createBookingSchema>;

/**
 * Create a confirmed booking entered by the provider's staff (`booking:create`) at the price they enter: per resource /
 * per person or a total (required, ADR-0014). With an `Idempotency-Key`, a retry of the same request returns the same
 * booking; a different request with that key is refused (422 IDEMPOTENCY_KEY_REUSED).
 */
export async function createDirectBooking(
  ctx: AuthenticatedContext,
  input: CreateInput,
  idempotencyKey?: string,
): Promise<{ booking: BookingView; replayed: boolean }> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:create');
  if (input.unitPriceMinor == null && input.totalMinor == null) throw priceRequired();
  return createAs({ orgCtx, providerId: orgCtx.organization.organizationId, agencyId: null }, input, idempotencyKey);
}

/**
 * An agency's booking request at an active provider (`booking:create`, agencies only): PENDING, capacity held until the
 * provider confirms or rejects it, or until the hold lapses (BR-BKG-02/03). Same idempotency contract as above.
 */
export async function createAgencyBooking(
  ctx: AuthenticatedContext,
  providerId: string,
  input: z.infer<typeof agencyBookingSchema>,
  idempotencyKey?: string,
): Promise<{ booking: BookingView; replayed: boolean }> {
  const orgCtx = await authorizeForKind(ctx, 'AGENCY', 'booking:create');
  return createAs({ orgCtx, providerId, agencyId: orgCtx.organization.organizationId }, input, idempotencyKey);
}

export const priceRequired = () => invalid('/unitPriceMinor', 'PRICE_REQUIRED', 'Enter the price.');

/** A total computed from a price per unit must still fit (422 TOTAL_TOO_LARGE instead of a database error). */
export function checkedTotal<T extends { totalMinor: number | null }>(price: T): T {
  if (price.totalMinor !== null && price.totalMinor > MAX_TOTAL_MINOR) {
    throw invalid('/unitPriceMinor', 'TOTAL_TOO_LARGE', 'The total is too large.');
  }
  return price;
}

/** Count a price per unit multiplies: resources for bookings by resource count, people otherwise. */
export const priceBasis = (b: { units: number; participants: number }) => (b.units > 0 ? b.units : b.participants);

async function createAs(
  { orgCtx, providerId, agencyId }: Party,
  input: CreateInput,
  idempotencyKey: string | undefined,
): Promise<{ booking: BookingView; replayed: boolean }> {
  // Keys are unique per provider; agencies get their own namespace so they never collide with each other or the staff.
  const storedKey = idempotencyKey
    ? agencyId
      ? `agency:${agencyId}:${idempotencyKey}`
      : `own:${idempotencyKey}`
    : null;
  const requestHash = hashOf(input);
  const result = await inTransaction(async (tx) => {
    if (storedKey) {
      // Serialize requests with the same key: a concurrent retry waits here and then sees the committed booking,
      // instead of failing capacity checks against it.
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`booking-idempotency:${providerId}:${storedKey}`}))`,
      );
      const existing = await tx.booking.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: providerId, idempotencyKey: storedKey } },
        select: { id: true, requestHash: true },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was used for a different request.');
        }
        return { id: existing.id, replayed: true };
      }
    }
    // Agencies: the provider must be active, and stay so until commit (a suspension waits for this transaction).
    if (agencyId) await activeProvider(providerId, tx);
    const p = await plan(tx, providerId, input);
    // Bookings by resource count also record how many people come (e.g. 3 ATVs for 5 people); no rule between them.
    if (p.units > 0 && !input.participants) {
      throw invalid('/participants', 'PARTICIPANTS_REQUIRED', 'Enter the number of people.');
    }
    const participants = p.participants || input.participants!;
    const bookingId = uuidv7();
    // Agencies send no price (schema); the provider's own bookings always carry one (checked above).
    const entered = agencyId ? null : enteredPrice(input, priceBasis({ units: p.units, participants }));
    const price = entered && checkedTotal(entered);
    const holdExpiresAt = agencyId
      ? new Date(holdExpiry(Date.now(), p.startsAt.getTime(), p.activity.effectiveBookingCutoffMinutes))
      : null;
    await tx.booking.create({
      data: {
        id: bookingId,
        organizationId: providerId,
        agencyOrganizationId: agencyId,
        activityId: p.activity.id,
        sessionId: p.session?.id ?? null,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        status: agencyId ? 'PENDING' : 'CONFIRMED',
        holdExpiresAt,
        seats: p.seats,
        units: p.units,
        participants,
        leadGuestName: input.leadGuestName,
        leadGuestPhone: input.leadGuestPhone,
        pickupInfo: input.pickupInfo ?? null,
        notes: input.notes ?? null,
        agencyReference: input.agencyReference ?? null,
        currency: CURRENCY,
        unitPriceMinor: price?.unitPriceMinor ?? null,
        totalMinor: price?.totalMinor ?? null,
        createdByUserId: orgCtx.user.id,
        idempotencyKey: storedKey,
        requestHash: storedKey ? requestHash : null,
        lines: {
          create: p.lines.map((l) => ({
            id: uuidv7(),
            categoryCode: l.categoryCode,
            categoryName: l.categoryName,
            quantity: l.quantity,
            capacityWeight: l.capacityWeight,
          })),
        },
        allocations: {
          create: p.allocations.map((a) => ({
            id: uuidv7(),
            organizationId: providerId,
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
    await audit(
      tx,
      orgCtx,
      { organizationId: providerId, agencyOrganizationId: agencyId },
      'booking.created',
      bookingId,
      {
        activityId: p.activity.id,
        start: utcToWallTime(p.startsAt, TIME_ZONE),
        status: agencyId ? 'PENDING' : 'CONFIRMED',
        seats: p.seats,
        units: p.units,
        participants,
        ...(price ? { unitPriceMinor: price.unitPriceMinor, totalMinor: price.totalMinor } : {}),
        ...(agencyId ? { agencyOrganizationId: agencyId, holdExpiresAt: holdExpiresAt!.toISOString() } : {}),
      },
    );
    return { id: bookingId, replayed: false };
  });
  return { booking: await readOne(orgCtx, result.id), replayed: result.replayed };
}

/* ---------- state changes ---------- */

export type LockedBooking = NonNullable<Awaited<ReturnType<typeof lockBooking>>>;

/** Lock a booking the acting organization may see: the provider's bookings, or the agency's own (404 otherwise). */
export async function lockBooking(tx: TransactionClient, orgCtx: OrganizationContext, bookingId: string) {
  const own = orgCtx.organization.organizationId;
  const scope =
    orgCtx.organization.kind === 'AGENCY'
      ? Prisma.sql`agency_organization_id = ${own}`
      : Prisma.sql`organization_id = ${own}`;
  await tx.$queryRaw(Prisma.sql`SELECT id FROM booking WHERE id = ${bookingId}::uuid AND ${scope} FOR UPDATE`);
  const booking = await tx.booking.findFirst({ where: { id: bookingId, ...scopeOf(orgCtx) } });
  if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
  return booking;
}

/** Give back what a booking holds: its resource allocations and session seats (BR-BKG-07). Booking row is locked. */
export async function release(tx: TransactionClient, booking: LockedBooking, now: Date) {
  await tx.resourceAllocation.updateMany({
    where: { bookingId: booking.id, changeId: null, releasedAt: null },
    data: { releasedAt: now },
  });
  if (booking.sessionId && booking.seats > 0) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM activity_session WHERE id = ${booking.sessionId}::uuid FOR UPDATE`);
    await tx.activitySession.update({
      where: { id: booking.sessionId },
      data: { bookedSeats: { decrement: booking.seats } },
    });
  }
}

export const notInState = (status: string, reason = 'INVALID_STATE') =>
  bookingError('INVALID_STATE_TRANSITION', 'This booking cannot be changed this way.', reason, { status });

/**
 * Cancel a booking (`booking:cancel`); resources and seats are released at once (BR-BKG-07). Providers may cancel any
 * pending or confirmed booking until it ends; agencies only their own, a pending request until the start and a confirmed
 * booking until the activity's cancellation cut-off (BR-BKG-08).
 */
export async function cancelBooking(
  ctx: AuthenticatedContext,
  bookingId: string,
  reason: string,
): Promise<BookingView> {
  const orgCtx = await authorize(ctx, 'booking:cancel');
  const byAgency = orgCtx.organization.kind === 'AGENCY';
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    if (booking.status !== 'CONFIRMED' && booking.status !== 'PENDING')
      throw notInState(booking.status, 'NOT_CANCELLABLE');
    const now = new Date();
    if (booking.endsAt <= now) {
      throw bookingError('INVALID_STATE_TRANSITION', 'This booking is already over.', 'BOOKING_ENDED');
    }
    if (byAgency) {
      const activity = await readActivityForBooking(tx, booking.organizationId, booking.activityId);
      if (
        !agencyMayCancel(
          booking.status,
          now.getTime(),
          booking.startsAt.getTime(),
          activity.effectiveCancellationCutoffMinutes,
        )
      ) {
        throw bookingError(
          'INVALID_STATE_TRANSITION',
          'It is too late to cancel; contact the provider.',
          'CANCELLATION_CUTOFF_PASSED',
        );
      }
    }
    await lockBookingSessions(tx, booking);
    await discardPendingChange(tx, booking.id, 'WITHDRAWN', 'BOOKING_CANCELLED', now);
    await release(tx, booking, now);
    const source = byAgency ? 'AGENCY_CANCELLED' : 'PROVIDER_CANCELLED';
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CANCELLED',
        cancelReason: reason,
        cancelSource: source,
        cancelledAt: now,
        version: { increment: 1 },
      },
    });
    await audit(tx, orgCtx, booking, 'booking.cancelled', bookingId, { from: booking.status, reason, source });
  });
  return readOne(orgCtx, bookingId);
}

/**
 * The provider accepts an agency's pending booking (`booking:update`) while its hold is still running, at the price it
 * enters now (required, ADR-0014): the agency sees the price from here on.
 */
export async function confirmBooking(
  ctx: AuthenticatedContext,
  bookingId: string,
  input: z.infer<typeof priceSchema>,
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:update');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    if (booking.status !== 'PENDING') throw notInState(booking.status, 'NOT_PENDING');
    if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date()) {
      throw bookingError('INVALID_STATE_TRANSITION', 'The hold has expired.', 'HOLD_EXPIRED');
    }
    const entered = enteredPrice(input, priceBasis(booking));
    if (!entered) throw priceRequired();
    const price = checkedTotal(entered);
    await tx.booking.update({
      where: { id: bookingId },
      data: { status: 'CONFIRMED', holdExpiresAt: null, ...price, version: { increment: 1 } },
    });
    await audit(tx, orgCtx, booking, 'booking.confirmed', bookingId, { from: 'PENDING', ...price });
  });
  return readOne(orgCtx, bookingId);
}

/** The provider turns down an agency's pending booking (`booking:cancel`), with a reason the agency sees. */
export async function rejectBooking(
  ctx: AuthenticatedContext,
  bookingId: string,
  reason: string,
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:cancel');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    if (booking.status !== 'PENDING') throw notInState(booking.status, 'NOT_PENDING');
    const now = new Date();
    await release(tx, booking, now);
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CANCELLED',
        cancelReason: reason,
        cancelSource: 'PROVIDER_REJECTED',
        cancelledAt: now,
        version: { increment: 1 },
      },
    });
    await audit(tx, orgCtx, booking, 'booking.rejected', bookingId, { from: 'PENDING', reason });
  });
  return readOne(orgCtx, bookingId);
}

/**
 * Worker job (BR-BKG-03): cancel pending bookings whose hold has lapsed and release their capacity. Rows locked by a
 * concurrent confirm or cancel are skipped and picked up next time; several workers may run it.
 */
export async function expireHeldBookings(limit = 100): Promise<{ expired: number }> {
  return inTransaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM booking
      WHERE status = 'PENDING' AND hold_expires_at <= now()
      ORDER BY hold_expires_at, id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED`);
    // Change requests (S8) whose hold lapsed: lock their bookings the same way; the booking itself stays as it was.
    const dueChanges = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT b.id FROM booking b
      WHERE EXISTS (
        SELECT 1 FROM booking_change c
        WHERE c.booking_id = b.id AND c.status = 'PENDING' AND c.hold_expires_at <= now())
      ORDER BY b.id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED`);
    const now = new Date();
    const bookings = await tx.booking.findMany({ where: { id: { in: due.map((d) => d.id) } } });
    const changes = await tx.bookingChange.findMany({
      where: { bookingId: { in: dueChanges.map((d) => d.id) }, status: 'PENDING' },
    });
    // Lock the affected sessions in id order before releasing, so concurrent batches never wait on each other in a cycle.
    const sessionIds = [
      ...new Set([
        ...bookings.flatMap((b) => (b.sessionId && b.seats > 0 ? [b.sessionId] : [])),
        ...changes.flatMap((c) => (c.sessionId && c.heldSeats > 0 ? [c.sessionId] : [])),
      ]),
    ].sort();
    if (sessionIds.length > 0) {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM activity_session WHERE id = ANY(${sessionIds}::uuid[]) ORDER BY id FOR UPDATE`,
      );
    }
    for (const booking of bookings) {
      const id = booking.id;
      await release(tx, booking, now);
      await tx.booking.update({
        where: { id },
        data: { status: 'CANCELLED', cancelSource: 'HOLD_EXPIRED', cancelledAt: now, version: { increment: 1 } },
      });
      await audit(tx, 'SYSTEM', booking, 'booking.expired', id, { from: 'PENDING' });
    }
    for (const change of changes) {
      await discardPendingChange(tx, change.bookingId, 'EXPIRED', null, now);
      await audit(
        tx,
        'SYSTEM',
        { organizationId: change.organizationId, agencyOrganizationId: change.agencyOrganizationId },
        'booking.change_expired',
        change.bookingId,
        { changeId: change.id },
      );
    }
    return { expired: bookings.length + changes.length };
  });
}

/* ---------- reads ---------- */

export const bookingInclude = {
  lines: { orderBy: { id: 'asc' } },
  changes: { where: { status: 'PENDING' } },
} as const;
type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

/** Text search of bookings: the exact booking number when the text is one, else / also the lead guest's name. */
export const searchConditions = (text: string): Prisma.BookingWhereInput[] => {
  const number = bookingNumberOf(text);
  return [
    ...(number !== null ? [{ number }] : []),
    ...(text.length >= 2 ? [{ leadGuestName: { contains: text, mode: 'insensitive' as const } }] : []),
  ];
};

export const scopeOf = (orgCtx: OrganizationContext) =>
  orgCtx.organization.kind === 'AGENCY'
    ? { agencyOrganizationId: orgCtx.organization.organizationId }
    : { organizationId: orgCtx.organization.organizationId };

export async function toViews(rows: BookingRow[]): Promise<BookingView[]> {
  const [activities, organizations] = await Promise.all([
    activityNames(rows.map((r) => r.activityId)),
    organizationNames(
      rows.flatMap((r) => [r.organizationId, ...(r.agencyOrganizationId ? [r.agencyOrganizationId] : [])]),
    ),
  ]);
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    status: row.status,
    activityId: row.activityId,
    activityName: activities.get(row.activityId) ?? '—',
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
    unitPriceMinor: row.unitPriceMinor,
    totalMinor: row.totalMinor,
    lines: row.lines.map((l) => ({ categoryCode: l.categoryCode, categoryName: l.categoryName, quantity: l.quantity })),
    createdAt: row.createdAt.toISOString(),
    cancelReason: row.cancelReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelSource: row.cancelSource,
    providerId: row.organizationId,
    providerName: organizations.get(row.organizationId) ?? '—',
    agencyId: row.agencyOrganizationId,
    agencyName: row.agencyOrganizationId ? (organizations.get(row.agencyOrganizationId) ?? '—') : null,
    holdExpiresAt: row.status === 'PENDING' && row.holdExpiresAt ? utcToWallTime(row.holdExpiresAt, TIME_ZONE) : null,
    version: row.version,
    pendingChange: row.changes[0] ? changeView(row.changes[0]) : null,
  }));
}

export async function readOne(orgCtx: OrganizationContext, bookingId: string): Promise<BookingView> {
  const row = await db().booking.findFirst({ where: { id: bookingId, ...scopeOf(orgCtx) }, include: bookingInclude });
  if (!row) throw new AppError('NOT_FOUND', 'Booking not found.');
  return (await toViews([row]))[0]!;
}

/** One booking (`booking:read`): the provider's own, or for an agency one it made; anything else is not found. */
export async function getBooking(ctx: AuthenticatedContext, bookingId: string): Promise<BookingView> {
  return readOne(await authorize(ctx, 'booking:read'), bookingId);
}

const encodeCursor = (row: { startsAt: Date; id: string }) =>
  Buffer.from(`${row.startsAt.toISOString()}|${row.id}`).toString('base64url');
function decodeCursor(cursor: string): { startsAt: Date; id: string } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const startsAt = new Date(at ?? '');
  if (!id || Number.isNaN(startsAt.getTime()) || !z.uuid().safeParse(id).success) {
    throw invalid('/cursor', 'CURSOR_INVALID', 'Invalid cursor.');
  }
  return { startsAt, id };
}

/**
 * Bookings starting on the given days (organization time zone), soonest first, a page at a time (`booking:read`).
 * Providers see all their bookings (direct and from agencies); agencies see only the bookings they made, at any provider.
 */
export async function listBookings(
  ctx: AuthenticatedContext,
  query: z.input<typeof bookingListSchema>,
): Promise<BookingPage> {
  return listBookingsIn(await authorize(ctx, 'booking:read'), query);
}

/** `listBookings` for an already authorized organization context (also used under support access, SPR-011). */
export async function listBookingsIn(
  orgCtx: OrganizationContext,
  query: z.input<typeof bookingListSchema>,
): Promise<BookingPage> {
  const q = bookingListSchema.parse(query);
  if (q.to < q.from || q.to > addDays(q.from, 92)) {
    throw invalid('/to', 'RANGE_INVALID', 'Choose a range of at most 3 months.');
  }
  const from = wallTimeToUtc(`${q.from}T00:00`, TIME_ZONE)!;
  const to = wallTimeToUtc(`${addDays(q.to, 1)}T00:00`, TIME_ZONE)!;
  const after = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await db().booking.findMany({
    where: {
      ...scopeOf(orgCtx),
      startsAt: { gte: from, lt: to },
      ...(q.status
        ? { status: q.status }
        : q.activeOnly === 'true'
          ? { status: { in: ['PENDING' as const, 'CONFIRMED' as const, 'COMPLETED' as const] } }
          : {}),
      ...(q.activityId ? { activityId: q.activityId } : {}),
      ...(q.partyId ? partyFilter(orgCtx, q.partyId) : {}),
      AND: [
        ...(q.needsDecision === 'true'
          ? [{ OR: [{ status: 'PENDING' as const }, { changes: { some: { status: 'PENDING' as const } } }] }]
          : []),
        ...(q.q
          ? [
              {
                OR: searchConditions(q.q),
              },
            ]
          : []),
        ...(after
          ? [{ OR: [{ startsAt: { gt: after.startsAt } }, { startsAt: after.startsAt, id: { gt: after.id } }] }]
          : []),
      ],
    },
    include: bookingInclude,
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  return {
    data: await toViews(page),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

/** `partyId` filter: providers narrow to one agency (or `direct`), agencies to one provider. */
const partyFilter = (orgCtx: OrganizationContext, partyId: string) =>
  orgCtx.organization.kind === 'AGENCY'
    ? { organizationId: partyId }
    : { agencyOrganizationId: partyId === 'direct' ? null : partyId };

/** Pending agency requests waiting for this provider, oldest deadline first (for the provider's start page). */
export async function countPendingBookings(ctx: AuthenticatedContext): Promise<number> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:read');
  const now = new Date();
  return db().booking.count({
    where: {
      organizationId: orgCtx.organization.organizationId,
      OR: [
        { status: 'PENDING', holdExpiresAt: { gt: now } },
        { status: 'CONFIRMED', changes: { some: { status: 'PENDING', holdExpiresAt: { gt: now } } } },
      ],
    },
  });
}

/**
 * Audit a booking event in the provider's log and, for agency bookings, in the agency's log too (BR-BKG-09).
 * `SYSTEM` = the worker (hold expiry).
 */
export async function audit(
  tx: TransactionClient,
  by: OrganizationContext | 'SYSTEM',
  booking: { organizationId: string; agencyOrganizationId: string | null },
  action: string,
  id: string,
  changes: Record<string, unknown>,
) {
  const organizations = [
    booking.organizationId,
    ...(booking.agencyOrganizationId ? [booking.agencyOrganizationId] : []),
  ];
  await enqueueBookingEvents(tx, by, booking, action, id, changes);
  for (const organizationId of organizations) {
    await recordAudit(tx, {
      actor: by === 'SYSTEM' ? { type: 'SYSTEM' } : { type: 'USER', userId: by.user.id },
      organizationId,
      action,
      target: { type: 'booking', id },
      changes,
      requestId: by === 'SYSTEM' ? `worker:${action}` : by.requestId,
      ip: by === 'SYSTEM' ? null : (by.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null),
      userAgent: by === 'SYSTEM' ? null : by.headers.get('user-agent'),
    });
  }
}

/* ---------- change requests (S8): shared helpers ---------- */

/** Lock sessions in id order before touching seats: transactions that touch two sessions never wait in a cycle. */
export async function lockSessions(tx: TransactionClient, ids: (string | null | undefined)[]) {
  const sorted = [...new Set(ids.filter((id): id is string => !!id))].sort();
  if (sorted.length > 0) {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM activity_session WHERE id = ANY(${sorted}::uuid[]) ORDER BY id FOR UPDATE`,
    );
  }
}

/** Lock the booking's session and its pending change's session (if any) in id order. Booking row is locked. */
export async function lockBookingSessions(tx: TransactionClient, booking: LockedBooking) {
  const change = await tx.bookingChange.findFirst({
    where: { bookingId: booking.id, status: 'PENDING' },
    select: { sessionId: true },
  });
  await lockSessions(tx, [booking.sessionId, change?.sessionId]);
}

type ChangeRow = Prisma.BookingChangeGetPayload<object>;
export type ChangeLine = QuoteLine & { capacityWeight: number };

export const changeLines = (row: ChangeRow) => row.lines as unknown as ChangeLine[];

const changeView = (row: ChangeRow): PendingChangeView => ({
  id: row.id,
  start: utcToWallTime(row.startsAt, TIME_ZONE),
  end: utcToWallTime(row.endsAt, TIME_ZONE),
  seats: row.seats,
  units: row.units,
  participants: row.participants,
  lines: changeLines(row).map(({ categoryCode, categoryName, quantity }) => ({ categoryCode, categoryName, quantity })),
  holdExpiresAt: utcToWallTime(row.holdExpiresAt, TIME_ZONE),
  createdAt: row.createdAt.toISOString(),
});

/** Give back what a change request holds: its extra allocations and the seats it added. Booking row is locked. */
export async function releaseChange(tx: TransactionClient, change: ChangeRow, now: Date) {
  await tx.resourceAllocation.updateMany({
    where: { changeId: change.id, releasedAt: null },
    data: { releasedAt: now },
  });
  if (change.sessionId && change.heldSeats > 0) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM activity_session WHERE id = ${change.sessionId}::uuid FOR UPDATE`);
    await tx.activitySession.update({
      where: { id: change.sessionId },
      data: { bookedSeats: { decrement: change.heldSeats } },
    });
  }
}

/** Close the booking's open change request (if any) and release what it holds. Booking row is locked. */
export async function discardPendingChange(
  tx: TransactionClient,
  bookingId: string,
  status: 'REJECTED' | 'EXPIRED' | 'WITHDRAWN',
  reason: string | null,
  now: Date,
): Promise<ChangeRow | null> {
  const change = await tx.bookingChange.findFirst({ where: { bookingId, status: 'PENDING' } });
  if (!change) return null;
  await releaseChange(tx, change, now);
  await tx.bookingChange.update({
    where: { id: change.id },
    data: { status, decisionReason: reason, decidedAt: now },
  });
  return change;
}
