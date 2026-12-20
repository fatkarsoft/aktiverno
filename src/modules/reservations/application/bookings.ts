import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import { activityNames, agencyUnitPrices, readActivityForBooking } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import {
  activeProvider,
  authorize,
  authorizeForKind,
  organizationNames,
  type OrganizationContext,
} from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { formatPhone } from '@/shared/phone';
import { uuidv7 } from '@/shared/ids';
import { CURRENCY, TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { freeUnits, heldOver, slotAt, type Hold } from '../domain/availability';
import { agencyMayCancel, bookingNumberOf, enteredPrice, holdExpiry, ridersRange } from '../domain/booking';
import { addDays, BOOKING_HORIZON_DAYS, isoWeekday } from '../domain/calendar';
import { enqueueBookingEvents } from './booking-events';
import { busyWindows, lockPools } from './busy';

/**
 * Bookings (UI: "randevu", FR-BKG, ADR-0016). The core invariant (BR-CAP-01) is enforced here, in one transaction:
 * activity share-locked → its pool row locked → free units recomputed from unavailability and active allocations →
 * booking and allocation written → audit. PostgreSQL is the only source of truth; nothing is cached or pre-reserved
 * elsewhere (ADR-0004). A booking takes `units` resources of the activity's pool for one of the day's start times; the
 * end follows from the activity's duration.
 * Direct bookings by the provider's staff are CONFIRMED (owner decision 2026-12-08). Agency bookings (S7) start PENDING,
 * hold their capacity for 24 h (or until the cut-off) and are confirmed or rejected by the provider; the worker cancels
 * expired holds. Agencies see every active provider (ADR-0012) but only their own bookings.
 */

const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const slotFields = {
  activityId: z.uuid(),
  /** One of the day's start times (`GET …/availability/slots`), wall time in Europe/Istanbul. */
  start: z.string().regex(WALL),
  /** Resources booked, e.g. 3 ATVs. */
  units: z.number().int().min(1).max(1000),
  /**
   * The end the caller was shown (from the quote or the start times). Optional; when sent it must still be the end the
   * activity's duration gives, else 409 `SLOT_CHANGED` (the duration changed meanwhile).
   */
  end: z.string().regex(WALL).optional(),
};

export const checkBookingVersion = (booking: LockedBooking, expectedVersion: number | undefined) => {
  if (expectedVersion !== undefined && booking.version !== expectedVersion) {
    throw new AppError('PRECONDITION_FAILED', 'This booking was changed meanwhile. Reload and try again.', {
      extensions: { reason: 'VERSION_MISMATCH', version: booking.version },
    });
  }
};

export const quoteSchema = z.object(slotFields).strict();

/**
 * The price the provider enters (ADR-0014): per resource / per person and/or a total, in kuruş. Agencies never send
 * one; the provider sets it on its own bookings and when confirming an agency request.
 */
/** Largest total a booking can carry (10 million TL; `total_minor` is a PostgreSQL INTEGER). */
export const MAX_TOTAL_MINOR = 1_000_000_000;

/** A phone number in any common spelling, stored as `formatPhone` writes it (+90 555 111 22 33). */
export const phoneField = z
  .string()
  .trim()
  .max(40)
  .transform((value, ctx) => {
    const phone = formatPhone(value);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: 'INVALID_PHONE' });
      return z.NEVER;
    }
    return phone;
  });

/**
 * Transfer fields as stored: the place is required with a transfer and dropped without one. `current` is the booking
 * being edited (what the request leaves out stays as it is).
 */
export function transferOf(
  input: { hasTransfer?: boolean; pickupPlace?: string | null },
  current: { hasTransfer: boolean; pickupPlace: string | null } = { hasTransfer: false, pickupPlace: null },
): { hasTransfer: boolean; pickupPlace: string | null } {
  const hasTransfer = input.hasTransfer ?? current.hasTransfer;
  const place = input.pickupPlace !== undefined ? input.pickupPlace || null : current.pickupPlace;
  if (!hasTransfer) return { hasTransfer: false, pickupPlace: null };
  if (!place || place.length < 2) {
    throw invalid('/pickupPlace', 'PICKUP_PLACE_REQUIRED', 'Enter where the customer is picked up.');
  }
  return { hasTransfer: true, pickupPlace: place };
}

/** People per booking on ATV activities (`ridersRange`); 422 PARTICIPANTS_PER_VEHICLE outside 2N − 1…2N. */
export function checkRiders(activityType: string, units: number, participants: number) {
  const range = ridersRange(activityType, units);
  if (range && (participants < range.min || participants > range.max)) {
    throw new AppError('VALIDATION_FAILED', `Enter ${range.min} or ${range.max} people for ${units} vehicles.`, {
      errors: [{ pointer: '/participants', code: 'PARTICIPANTS_PER_VEHICLE' }],
      extensions: { reason: 'PARTICIPANTS_PER_VEHICLE', min: range.min, max: range.max },
    });
  }
}
export const priceFields = {
  unitPriceMinor: z.number().int().min(0).max(100_000_000).nullish(),
  totalMinor: z.number().int().min(0).max(MAX_TOTAL_MINOR).nullish(),
};
const decisionVersion = { expectedVersion: z.number().int().min(0).optional() };
export const priceSchema = z.object({ ...priceFields, ...decisionVersion }).strict();

export const createBookingSchema = z
  .object({
    ...slotFields,
    /** The customer (owner 2026-12-20: "müşteri", formerly the lead guest): name and a valid phone number. */
    leadGuestName: z.string().trim().min(2).max(120),
    leadGuestPhone: phoneField,
    /** People coming; on ATV activities 2 per vehicle, one vehicle may carry one (`ridersRange`). */
    participants: z.number().int().min(1).max(10_000),
    /** Booking description (shown as "Randevu açıklaması"). */
    notes: z.string().trim().max(2000).nullish(),
    /** Pick-up from a hotel or another place; the place is required with a transfer (`transferOf`). */
    hasTransfer: z.boolean().optional(),
    pickupPlace: z.string().trim().max(200).nullish(),
    ...priceFields,
  })
  .strict();

/** Agency booking request: as above, without a price — the provider prices it when confirming (ADR-0014). */
export const agencyBookingSchema = createBookingSchema.omit({ unitPriceMinor: true, totalMinor: true });

export const cancelBookingSchema = z.object({ reason: z.string().trim().min(2).max(500) }).strict();
export const rejectionSchema = cancelBookingSchema.extend(decisionVersion);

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

/** Feasibility of a slot (time and resources); no price (ADR-0014). */
export type Quote = { start: string; end: string; units: number };

export type BookingView = {
  id: string;
  /** Booking number shown to people (ADR-0015). */
  number: number;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  activityId: string;
  activityName: string;
  start: string;
  end: string;
  /** Resources booked; 0 only on bookings made per person before ADR-0015. */
  units: number;
  participants: number;
  leadGuestName: string;
  leadGuestPhone: string;
  notes: string | null;
  hasTransfer: boolean;
  pickupPlace: string | null;
  currency: string;
  /** Price per resource as entered by the provider (per person on bookings before ADR-0015); null for a typed total. */
  unitPriceMinor: number | null;
  /** Null while an agency request waits for the provider (agencies see prices only once confirmed). */
  totalMinor: number | null;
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
  /**
   * The provider's price definition for this agency and activity (FR-PRC-05), offered as the price per resource when
   * confirming an agency request. Only for the provider, on a pending request booked by resource count; else null.
   */
  suggestedUnitPriceMinor: number | null;
};

export type PendingChangeView = {
  id: string;
  start: string;
  end: string;
  units: number;
  participants: number;
  holdExpiresAt: string;
  createdAt: string;
};

export type BookingPage = { data: BookingView[]; nextCursor: string | null };

export const bookingError = (
  code: 'CONFLICT' | 'CAPACITY_EXCEEDED' | 'CUTOFF_PASSED' | 'INVALID_STATE_TRANSITION',
  message: string,
  reason: string,
  extra: Record<string, unknown> = {},
) => new AppError(code, message, { extensions: { reason, ...extra } });
export const invalid = (pointer: string, code: string, message: string) =>
  new AppError('VALIDATION_FAILED', message, { errors: [{ pointer, code }], extensions: { reason: code } });

export type SlotInput = z.infer<typeof quoteSchema>;

/**
 * What a booking already holds, counted as available to its own change request (S8): its holds of the planned pool
 * that cover the whole new interval (`heldOver`). Anything else is held in addition until decided.
 */
export type Credit = readonly Hold[];

/**
 * Validate the requested slot and amount against the activity, lock what has to be locked and compute everything a
 * booking needs. Throws domain errors; never writes. With a `credit`, only what exceeds it must be free (`extraUnits`).
 * With `keep`, the interval is taken as it is instead of from today's start times: a booking whose time does not change
 * (a new resource count only) or an approved change request keeps the interval it was made for, even if the activity's
 * hours or duration changed since.
 */
export async function plan(
  tx: TransactionClient,
  organizationId: string,
  input: SlotInput,
  credit?: Credit,
  keep?: { startsAt: Date; endsAt: Date },
) {
  const activity = await readActivityForBooking(tx, organizationId, input.activityId);
  if (activity.status !== 'ACTIVE') {
    throw bookingError('CONFLICT', 'This activity is not on sale.', 'ACTIVITY_NOT_ACTIVE');
  }
  let startsAt: Date;
  let endsAt: Date;
  if (keep) {
    ({ startsAt, endsAt } = keep);
  } else {
    // When: one of the day's start times; the end follows from the duration.
    const date = input.start.slice(0, 10);
    const slot = slotAt(activity.openingHours, isoWeekday(date), activity.durationMinutes, input.start.slice(11));
    if (!slot) {
      throw new AppError('VALIDATION_FAILED', 'Choose one of the start times offered.', {
        errors: [{ pointer: '/start', code: 'NOT_A_START_TIME' }],
        extensions: { reason: 'NOT_A_START_TIME' },
      });
    }
    const start = wallTimeToUtc(input.start, TIME_ZONE);
    const endWall = slot.end === '24:00' ? `${addDays(date, 1)}T00:00` : `${date}T${slot.end}`;
    const end = wallTimeToUtc(endWall, TIME_ZONE);
    if (!start || !end) throw invalid('/start', 'NOT_A_START_TIME', 'This time does not exist on that day.');
    if (input.end !== undefined && input.end !== endWall) {
      throw bookingError('CONFLICT', 'The activity’s duration changed. Check the time again.', 'SLOT_CHANGED', {
        end: endWall,
      });
    }
    if (date > addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), BOOKING_HORIZON_DAYS)) {
      throw invalid('/start', 'BEYOND_HORIZON', 'Too far ahead.');
    }
    startsAt = start;
    endsAt = end;
  }
  if (startsAt.getTime() <= Date.now() + activity.bookingCutoffMinutes * 60_000)
    throw bookingError('CUTOFF_PASSED', 'Booking for this time has closed.', 'CUTOFF_PASSED');

  // Resources: lock the activity's pool, recount what is free over the booking, compute the allocation.
  const range = { start: startsAt.getTime(), end: endsAt.getTime() };
  const link = await tx.activityPool.findFirst({ where: { organizationId, activityId: activity.id } });
  const [pool] = link ? await lockPools(tx, organizationId, [link.poolId]) : [];
  if (!pool || pool.archivedAt) {
    throw bookingError('CONFLICT', 'This activity has no resources to sell.', 'NO_POOL');
  }
  const busy = await busyWindows(tx, organizationId, [pool.id], startsAt, endsAt);
  const free = freeUnits(pool.quantity, busy.get(pool.id) ?? [], range);
  const held = credit ? Math.min(input.units, heldOver(credit, pool.id, range)) : 0;
  if (input.units - held > free) {
    throw bookingError('CAPACITY_EXCEEDED', 'Not enough resources are free for this time.', 'CAPACITY_EXCEEDED', {
      poolId: pool.id,
      needed: input.units,
      free: free + held,
    });
  }
  return { activity, startsAt, endsAt, range, poolId: pool.id, units: input.units, extraUnits: input.units - held };
}
export type Plan = Awaited<ReturnType<typeof plan>>;

export const quoteOf = (p: Plan): Quote => ({
  start: utcToWallTime(p.startsAt, TIME_ZONE),
  end: utcToWallTime(p.endsAt, TIME_ZONE),
  units: p.units,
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

/** Count a price per unit multiplies: resources; people only on bookings made per person before ADR-0015. */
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
  const transfer = transferOf(input);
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
    const participants = input.participants;
    checkRiders(p.activity.type, p.units, participants);
    const bookingId = uuidv7();
    // Agencies send no price (schema); the provider's own bookings always carry one (checked above).
    const entered = agencyId ? null : enteredPrice(input, p.units);
    const price = entered && checkedTotal(entered);
    const holdExpiresAt = agencyId
      ? new Date(holdExpiry(Date.now(), p.startsAt.getTime(), p.activity.bookingCutoffMinutes))
      : null;
    await tx.booking.create({
      data: {
        id: bookingId,
        organizationId: providerId,
        agencyOrganizationId: agencyId,
        activityId: p.activity.id,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        status: agencyId ? 'PENDING' : 'CONFIRMED',
        holdExpiresAt,
        units: p.units,
        participants,
        leadGuestName: input.leadGuestName,
        leadGuestPhone: input.leadGuestPhone,
        notes: input.notes ?? null,
        ...transfer,
        currency: CURRENCY,
        unitPriceMinor: price?.unitPriceMinor ?? null,
        totalMinor: price?.totalMinor ?? null,
        createdByUserId: orgCtx.user.id,
        idempotencyKey: storedKey,
        requestHash: storedKey ? requestHash : null,
        allocations: {
          create: {
            id: uuidv7(),
            organizationId: providerId,
            poolId: p.poolId,
            quantity: p.units,
            startsAt: p.startsAt,
            endsAt: p.endsAt,
          },
        },
      },
    });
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

/** Give back what a booking holds: its resource allocations (BR-BKG-07). Booking row is locked. */
export async function release(tx: TransactionClient, booking: LockedBooking, now: Date) {
  await tx.resourceAllocation.updateMany({
    where: { bookingId: booking.id, changeId: null, releasedAt: null },
    data: { releasedAt: now },
  });
}

export const notInState = (status: string, reason = 'INVALID_STATE') =>
  bookingError('INVALID_STATE_TRANSITION', 'This booking cannot be changed this way.', reason, { status });

/**
 * Cancel a booking (`booking:cancel`); its resources are released at once (BR-BKG-07). Providers may cancel any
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
        !agencyMayCancel(booking.status, now.getTime(), booking.startsAt.getTime(), activity.cancellationCutoffMinutes)
      ) {
        throw bookingError(
          'INVALID_STATE_TRANSITION',
          'It is too late to cancel; contact the provider.',
          'CANCELLATION_CUTOFF_PASSED',
        );
      }
    }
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
    checkBookingVersion(booking, input.expectedVersion);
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
  expectedVersion?: number,
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:cancel');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    checkBookingVersion(booking, expectedVersion);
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

export const bookingInclude = { changes: { where: { status: 'PENDING' } } } as const;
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

/**
 * Views of booking rows. `viewer` is the organization reading them: a provider also gets its price definitions on
 * pending agency requests (`suggestedUnitPriceMinor`); agencies and other callers never do.
 */
export async function toViews(rows: BookingRow[], viewer?: OrganizationContext): Promise<BookingView[]> {
  const providerId = viewer?.organization.kind === 'PROVIDER' ? viewer.organization.organizationId : null;
  const priced = providerId
    ? rows.filter(
        (r) => r.status === 'PENDING' && r.agencyOrganizationId && r.units > 0 && r.organizationId === providerId,
      )
    : [];
  const [activities, organizations, suggested] = await Promise.all([
    activityNames(rows.map((r) => r.activityId)),
    organizationNames(
      rows.flatMap((r) => [r.organizationId, ...(r.agencyOrganizationId ? [r.agencyOrganizationId] : [])]),
    ),
    agencyUnitPrices(
      providerId ?? '',
      priced.map((r) => ({ agencyId: r.agencyOrganizationId!, activityId: r.activityId })),
    ),
  ]);
  const suggestionOf = (row: BookingRow) =>
    priced.includes(row) ? (suggested.get(`${row.agencyOrganizationId}:${row.activityId}`) ?? null) : null;
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    status: row.status,
    activityId: row.activityId,
    activityName: activities.get(row.activityId) ?? '—',
    start: utcToWallTime(row.startsAt, TIME_ZONE),
    end: utcToWallTime(row.endsAt, TIME_ZONE),
    units: row.units,
    participants: row.participants,
    leadGuestName: row.leadGuestName,
    leadGuestPhone: row.leadGuestPhone,
    notes: row.notes,
    hasTransfer: row.hasTransfer,
    pickupPlace: row.pickupPlace,
    currency: row.currency,
    unitPriceMinor: row.unitPriceMinor,
    totalMinor: row.totalMinor,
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
    suggestedUnitPriceMinor: suggestionOf(row),
  }));
}

export async function readOne(orgCtx: OrganizationContext, bookingId: string): Promise<BookingView> {
  const row = await db().booking.findFirst({ where: { id: bookingId, ...scopeOf(orgCtx) }, include: bookingInclude });
  if (!row) throw new AppError('NOT_FOUND', 'Booking not found.');
  return (await toViews([row], orgCtx))[0]!;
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
        ...(q.needsDecision === 'true' ? [pendingDecisionFilter()] : []),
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
    data: await toViews(page, orgCtx),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

/** `partyId` filter: providers narrow to one agency (or `direct`), agencies to one provider. */
const partyFilter = (orgCtx: OrganizationContext, partyId: string) =>
  orgCtx.organization.kind === 'AGENCY'
    ? { organizationId: partyId }
    : { agencyOrganizationId: partyId === 'direct' ? null : partyId };

/** Requests the provider can still decide: pending bookings and pending changes whose hold has not expired. */
function pendingDecisionFilter(): Prisma.BookingWhereInput {
  const now = new Date();
  return {
    OR: [
      { status: 'PENDING', holdExpiresAt: { gt: now } },
      { status: 'CONFIRMED', changes: { some: { status: 'PENDING', holdExpiresAt: { gt: now } } } },
    ],
  };
}

/** Pending agency requests waiting for this provider. */
export async function countPendingBookings(ctx: AuthenticatedContext): Promise<number> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:read');
  return db().booking.count({
    where: {
      organizationId: orgCtx.organization.organizationId,
      ...pendingDecisionFilter(),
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

type ChangeRow = Prisma.BookingChangeGetPayload<object>;

const changeView = (row: ChangeRow): PendingChangeView => ({
  id: row.id,
  start: utcToWallTime(row.startsAt, TIME_ZONE),
  end: utcToWallTime(row.endsAt, TIME_ZONE),
  units: row.units,
  participants: row.participants,
  holdExpiresAt: utcToWallTime(row.holdExpiresAt, TIME_ZONE),
  createdAt: row.createdAt.toISOString(),
});

/** Give back what a change request holds: its extra allocations. Booking row is locked. */
export async function releaseChange(tx: TransactionClient, change: ChangeRow, now: Date) {
  await tx.resourceAllocation.updateMany({
    where: { changeId: change.id, releasedAt: null },
    data: { releasedAt: now },
  });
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
