import { z } from 'zod';
import { inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { auditTrail } from '@/modules/audit';
import { readActivityForBooking } from '@/modules/catalog';
import { userNames, type AuthenticatedContext } from '@/modules/identity';
import { authorize, authorizeForKind, type OrganizationContext } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { agencyMayCancel, enteredPrice, holdExpiry, ridersRange } from '../domain/booking';
import {
  audit,
  bookingError,
  checkBookingVersion,
  createBookingSchema,
  discardPendingChange,
  invalid,
  lockBooking,
  notInState,
  plan,
  checkedTotal,
  priceBasis,
  priceRequired,
  type priceSchema,
  quoteOf,
  readOne,
  release,
  releaseChange,
  RollbackWith,
  type BookingView,
  type Credit,
  checkRiders,
  transferOf,
  type LockedBooking,
  type Plan,
  type Quote,
  type SlotInput,
} from './bookings';

/**
 * Booking lifecycle after creation (S8, BR-BKG-05/06/08). Owner decisions 2026-12-09:
 * - Staff modify any pending or confirmed booking directly. Prices are the provider's (ADR-0014): a booking priced per
 *   resource follows the new count unless a new price is given; one priced by total keeps its total. The
 *   old places are released and the new ones taken in one transaction: if they do not fit, nothing changes (BR-BKG-06).
 * - Agencies change guest details directly. A change of start time or resource count on a pending request is applied (it stays
 *   pending); on a confirmed booking it becomes a change request: the new places are held next to the current ones for
 *   24 h (or until the cut-off) and the provider approves (the booking moves) or rejects (it stays as it was).
 * - Only staff mark bookings completed or no-show, after the start. No automatic completion.
 */

export const modifyBookingSchema = createBookingSchema
  .omit({ activityId: true })
  .partial()
  .extend({ expectedVersion: z.number().int().min(0).optional() })
  .strict();
export type ModifyInput = z.infer<typeof modifyBookingSchema>;
export const changeSlotSchema = modifyBookingSchema.pick({ start: true, end: true, units: true });

/**
 * A new start time and/or resource count; what is not sent stays as it is, and the same start or count sent again is no
 * change (it neither re-plans nor files a change request). A supplied end is checked either way (`checkEnd`).
 */
const changesSlot = (booking: LockedBooking, input: { start?: string; units?: number }) =>
  (input.start !== undefined && input.start !== utcToWallTime(booking.startsAt, TIME_ZONE)) ||
  (input.units !== undefined && input.units !== booking.units);

/**
 * `end` only confirms the interval the caller was shown: it needs a start, and when the start stays it must be the
 * booking's saved end (a move checks it against the new start's slot in `plan`).
 */
const checkEnd = (booking: LockedBooking, input: { start?: string; end?: string }) => {
  if (input.end === undefined) return;
  if (input.start === undefined) throw invalid('/end', 'START_REQUIRED', 'Send the start together with the end.');
  const saved = utcToWallTime(booking.endsAt, TIME_ZONE);
  if (input.start === utcToWallTime(booking.startsAt, TIME_ZONE) && input.end !== saved) {
    throw bookingError('CONFLICT', 'This booking’s times changed. Check the time again.', 'SLOT_CHANGED', {
      end: saved,
    });
  }
};
/**
 * The slot to plan for a change. A booking whose start stays (a new resource count only, or the same start sent again)
 * keeps the interval it has (`keep`), even if the activity's hours or duration changed since it was made.
 */
const slotOf = (booking: LockedBooking, input: { start?: string; end?: string; units?: number }) => {
  checkEnd(booking, input);
  const units = input.units ?? booking.units;
  // Bookings made per person before ADR-0015 have no resource count: a change needs one.
  if (units < 1) throw invalid('/units', 'UNITS_REQUIRED', 'Enter how many to book.');
  const current = utcToWallTime(booking.startsAt, TIME_ZONE);
  const moves = input.start !== undefined && input.start !== current;
  const slot: SlotInput = {
    activityId: booking.activityId,
    start: input.start ?? current,
    units,
    ...(moves && input.end !== undefined ? { end: input.end } : {}),
  };
  return { slot, keep: moves ? undefined : { startsAt: booking.startsAt, endsAt: booking.endsAt } };
};

const assertOpen = (booking: LockedBooking, now: Date) => {
  if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED')
    throw notInState(booking.status, 'NOT_MODIFIABLE');
  if (booking.startsAt <= now) {
    throw bookingError('INVALID_STATE_TRANSITION', 'This booking has already started.', 'BOOKING_STARTED');
  }
};

/** Write a planned slot onto the booking (its previous places are already released). */
async function applySlot(
  tx: TransactionClient,
  booking: LockedBooking,
  p: Plan,
  opts: {
    /** A price the provider entered with this change; otherwise see `priceAfter`. */
    price?: Price | null;
    participants?: number;
    holdExpiresAt?: Date | null;
  },
) {
  const participants = opts.participants ?? booking.participants;
  const price = checkedTotal(opts.price ?? priceAfter(booking, { units: p.units, participants }));
  await tx.resourceAllocation.create({
    data: {
      id: uuidv7(),
      organizationId: booking.organizationId,
      bookingId: booking.id,
      poolId: p.poolId,
      quantity: p.units,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
    },
  });
  await tx.booking.update({
    where: { id: booking.id },
    data: {
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      units: p.units,
      participants,
      unitPriceMinor: price.unitPriceMinor,
      totalMinor: price.totalMinor,
      ...(opts.holdExpiresAt !== undefined ? { holdExpiresAt: opts.holdExpiresAt } : {}),
      version: { increment: 1 },
    },
  });
}

type Price = { unitPriceMinor: number | null; totalMinor: number | null };

/**
 * The price after a new count when the provider entered none (ADR-0014): a price per resource follows the count; a total
 * stays as it was; an unpriced agency request stays unpriced.
 */
const priceAfter = (booking: LockedBooking, counts: { units: number; participants: number }): Price => {
  // A booking priced per person before ADR-0015 moving to a resource count: the per-person rate is not a rate per
  // resource, so the agreed total stays as a typed total until the provider enters a new price.
  if (booking.units === 0 && counts.units > 0) return { unitPriceMinor: null, totalMinor: booking.totalMinor };
  return booking.unitPriceMinor !== null && booking.totalMinor !== null
    ? { unitPriceMinor: booking.unitPriceMinor, totalMinor: booking.unitPriceMinor * priceBasis(counts) }
    : { unitPriceMinor: booking.unitPriceMinor, totalMinor: booking.totalMinor };
};

const priceTouched = (input: { unitPriceMinor?: unknown; totalMinor?: unknown }) =>
  input.unitPriceMinor !== undefined || input.totalMinor !== undefined;

const guestData = (input: ModifyInput, booking: LockedBooking) => ({
  // People count; on ATV activities checked against the vehicles (`checkRiders`).
  ...(input.participants !== undefined ? { participants: input.participants } : {}),
  ...(input.leadGuestName !== undefined ? { leadGuestName: input.leadGuestName } : {}),
  ...(input.leadGuestPhone !== undefined ? { leadGuestPhone: input.leadGuestPhone } : {}),
  ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
  ...(input.hasTransfer !== undefined || input.pickupPlace !== undefined ? transferOf(input, booking) : {}),
});

/** The booking's own current holds (not those of a change request), lent to its change request where they cover it. */
async function creditOf(tx: TransactionClient, booking: LockedBooking): Promise<Credit> {
  const own = await tx.resourceAllocation.findMany({
    where: { bookingId: booking.id, changeId: null, releasedAt: null },
  });
  return own.map((a) => ({
    poolId: a.poolId,
    start: a.startsAt.getTime(),
    end: a.endsAt.getTime(),
    quantity: a.quantity,
  }));
}

type Path = 'APPLY' | 'REQUEST';
/** Staff and pending requests apply at once; an agency's change of a confirmed booking needs the provider. */
const pathOf = (orgCtx: OrganizationContext, booking: LockedBooking): Path =>
  orgCtx.organization.kind === 'AGENCY' && booking.status === 'CONFIRMED' ? 'REQUEST' : 'APPLY';

/**
 * Plan a new slot for a locked booking inside the caller's transaction. APPLY releases the current places first (the
 * transaction rolls back if the new ones do not fit); REQUEST credits them and holds only the difference.
 */
async function planChange(
  tx: TransactionClient,
  orgCtx: OrganizationContext,
  booking: LockedBooking,
  input: { start?: string; end?: string; units?: number },
  now: Date,
) {
  const activity = await readActivityForBooking(tx, booking.organizationId, booking.activityId);
  const path = pathOf(orgCtx, booking);
  if (await tx.bookingChange.count({ where: { bookingId: booking.id, status: 'PENDING' } })) {
    throw bookingError('CONFLICT', 'A change request is waiting for the provider.', 'CHANGE_PENDING');
  }
  if (orgCtx.organization.kind === 'AGENCY') {
    if (
      booking.status === 'CONFIRMED' &&
      !agencyMayCancel('CONFIRMED', now.getTime(), booking.startsAt.getTime(), activity.cancellationCutoffMinutes)
    ) {
      throw bookingError(
        'INVALID_STATE_TRANSITION',
        'It is too late to change this booking; contact the provider.',
        'MODIFICATION_CUTOFF_PASSED',
      );
    }
  }
  if (booking.status === 'PENDING' && (!booking.holdExpiresAt || booking.holdExpiresAt <= now)) {
    throw bookingError('INVALID_STATE_TRANSITION', 'The hold has expired.', 'HOLD_EXPIRED');
  }
  const { slot, keep } = slotOf(booking, input);
  if (path === 'APPLY') {
    await release(tx, booking, now);
    return { path, activity, p: await plan(tx, booking.organizationId, slot, undefined, keep) };
  }
  return { path, activity, p: await plan(tx, booking.organizationId, slot, await creditOf(tx, booking), keep) };
}

/**
 * Modify a booking (`booking:update`). Guest details and the people count change directly. A new start time and/or
 * resource count is applied at once, except an agency's change of a confirmed booking, which becomes a change request.
 * `expectedVersion` guards against overwriting a change made meanwhile (412 VERSION_MISMATCH).
 */
export async function modifyBooking(
  ctx: AuthenticatedContext,
  bookingId: string,
  input: ModifyInput,
): Promise<BookingView> {
  const orgCtx = await authorize(ctx, 'booking:update');
  const byAgency = orgCtx.organization.kind === 'AGENCY';
  // Prices are the provider's (ADR-0014).
  if (byAgency && priceTouched(input)) {
    throw new AppError('FORBIDDEN', 'You may not change the price.', { extensions: { permission: 'booking:update' } });
  }
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    checkBookingVersion(booking, input.expectedVersion);
    const now = new Date();
    assertOpen(booking, now);
    // On bookings priced per person before ADR-0015 the people count is what is billed: it changes only together with a
    // move to a resource count (which keeps the agreed total), never on its own.
    if (
      booking.units === 0 &&
      input.participants !== undefined &&
      input.participants !== booking.participants &&
      input.units === undefined
    ) {
      throw invalid(
        '/participants',
        'PARTICIPANTS_BILLED',
        'This booking is priced per person; enter a resource count.',
      );
    }
    const guest = guestData(input, booking);
    const fields = Object.keys(guest);
    // A new price (staff only): an agency request is priced when it is confirmed, not before. It is multiplied by the
    // counts the booking ends up with: the current ones here, the planned ones for a new slot (below).
    if (priceTouched(input) && booking.status === 'PENDING') {
      throw bookingError('INVALID_STATE_TRANSITION', 'The price is set when confirming.', 'PRICE_ON_CONFIRM');
    }
    const priceFor = (counts: { units: number; participants: number }): Price | null => {
      if (!priceTouched(input)) return null;
      const entered = enteredPrice(input, priceBasis(counts));
      if (!entered) throw priceRequired();
      return checkedTotal(entered);
    };
    checkEnd(booking, input);
    if (!changesSlot(booking, input)) {
      if (input.participants !== undefined && booking.units > 0) {
        const { type } = await tx.activity.findFirstOrThrow({
          where: { id: booking.activityId, organizationId: booking.organizationId },
          select: { type: true },
        });
        checkRiders(type, booking.units, input.participants);
      }
      const price = priceFor({ units: booking.units, participants: input.participants ?? booking.participants });
      if (fields.length === 0 && !price) return;
      await tx.booking.update({
        where: { id: bookingId },
        data: { ...guest, ...(price ?? {}), version: { increment: 1 } },
      });
      // A new price is news for the agency (it pays it); guest details alone are not.
      await audit(tx, orgCtx, booking, price ? 'booking.price_changed' : 'booking.updated', bookingId, {
        fields,
        ...(price ?? {}),
      });
      return;
    }
    const { path, activity, p } = await planChange(tx, orgCtx, booking, input, now);
    const participants = input.participants ?? booking.participants;
    checkRiders(activity.type, p.units, participants);
    const price = priceFor({ units: p.units, participants });
    if (path === 'APPLY') {
      const holdExpiresAt =
        booking.status === 'PENDING'
          ? new Date(
              Math.min(booking.holdExpiresAt!.getTime(), p.startsAt.getTime() - activity.bookingCutoffMinutes * 60_000),
            )
          : undefined;
      await applySlot(tx, booking, p, { price, participants: input.participants, holdExpiresAt });
      if (fields.length > 0) await tx.booking.update({ where: { id: bookingId }, data: guest });
      await audit(tx, orgCtx, booking, 'booking.modified', bookingId, {
        from: { start: utcToWallTime(booking.startsAt, TIME_ZONE), units: booking.units },
        to: { start: utcToWallTime(p.startsAt, TIME_ZONE), units: p.units },
        ...(price ?? {}),
        ...(fields.length ? { fields } : {}),
      });
      return;
    }
    // Change request (agency, confirmed booking): hold the difference until the provider decides.
    const changeId = uuidv7();
    // The request lapses at the latest when the current booking starts: a started booking cannot be moved (BR-BKG-06).
    const holdExpiresAt = new Date(
      Math.min(
        holdExpiry(now.getTime(), p.startsAt.getTime(), activity.bookingCutoffMinutes),
        booking.startsAt.getTime(),
      ),
    );
    await tx.bookingChange.create({
      data: {
        id: changeId,
        bookingId,
        organizationId: booking.organizationId,
        agencyOrganizationId: booking.agencyOrganizationId!,
        status: 'PENDING',
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        units: p.units,
        participants,
        holdExpiresAt,
        createdByUserId: orgCtx.user.id,
      },
    });
    if (p.extraUnits > 0) {
      await tx.resourceAllocation.create({
        data: {
          id: uuidv7(),
          organizationId: booking.organizationId,
          bookingId,
          changeId,
          poolId: p.poolId,
          quantity: p.extraUnits,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
        },
      });
    }
    // Guest details apply at once. The people count waits on the change request and is applied with the new resource
    // count on approval when it depends on that count: it is billed (priced per person, units 0), or it is bound to the
    // vehicle count (ATV, BR-BKG-15), so a rejected or lapsed request cannot leave e.g. 2 vehicles with 6 riders.
    const heldPeople = booking.units === 0 || ridersRange(activity.type, p.units) !== null;
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        ...guest,
        ...(heldPeople ? { participants: booking.participants } : {}),
        version: { increment: 1 },
      },
    });
    await audit(tx, orgCtx, booking, 'booking.change_requested', bookingId, {
      changeId,
      start: utcToWallTime(p.startsAt, TIME_ZONE),
      units: p.units,
      holdExpiresAt: holdExpiresAt.toISOString(),
      ...(fields.length ? { fields } : {}),
    });
  });
  return readOne(orgCtx, bookingId);
}

/** Feasibility of a new slot for an existing booking, without changing anything (`booking:update`). */
export async function quoteBookingChange(
  ctx: AuthenticatedContext,
  bookingId: string,
  input: z.infer<typeof changeSlotSchema>,
): Promise<Quote> {
  const orgCtx = await authorize(ctx, 'booking:update');
  try {
    await inTransaction(async (tx) => {
      const booking = await lockBooking(tx, orgCtx, bookingId);
      const now = new Date();
      assertOpen(booking, now);
      throw new RollbackWith(quoteOf((await planChange(tx, orgCtx, booking, input, now)).p));
    });
  } catch (error) {
    if (error instanceof RollbackWith) return error.value as Quote;
    throw error;
  }
  throw new Error('unreachable');
}

const noPendingChange = () =>
  bookingError('INVALID_STATE_TRANSITION', 'There is no change request to decide.', 'NO_PENDING_CHANGE');

/**
 * The provider approves an agency's change request (`booking:update`): the current places and the held difference are
 * released and the new slot is taken in one transaction. The price (ADR-0014): the one entered now, or a price per
 * resource / per person applied to the new count; a booking priced by total needs a new price (422 PRICE_REQUIRED).
 */
export async function approveBookingChange(
  ctx: AuthenticatedContext,
  bookingId: string,
  input: z.infer<typeof priceSchema> = {},
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:update');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    checkBookingVersion(booking, input.expectedVersion);
    const now = new Date();
    const change = await tx.bookingChange.findFirst({ where: { bookingId, status: 'PENDING' } });
    if (!change || booking.status !== 'CONFIRMED') throw noPendingChange();
    assertOpen(booking, now);
    if (change.holdExpiresAt <= now) {
      throw bookingError('INVALID_STATE_TRANSITION', 'The change request has expired.', 'HOLD_EXPIRED');
    }
    await release(tx, booking, now);
    await releaseChange(tx, change, now);
    const slot: SlotInput = {
      activityId: booking.activityId,
      start: utcToWallTime(change.startsAt, TIME_ZONE),
      units: change.units,
    };
    // The interval the agency asked for, as it was held (not recomputed from today's duration or hours).
    const p = await plan(tx, booking.organizationId, slot, undefined, {
      startsAt: change.startsAt,
      endsAt: change.endsAt,
    });
    const counts = { units: p.units, participants: change.participants };
    const price =
      enteredPrice(input, priceBasis(counts)) ??
      // A rate follows the new count (a per-person rate moving to a resource count keeps its agreed total, see
      // `priceAfter`); a typed total, legacy or not, needs a new price.
      (booking.unitPriceMinor !== null ? priceAfter(booking, counts) : null);
    if (!price) throw priceRequired();
    await applySlot(tx, booking, p, { price, participants: change.participants });
    await tx.bookingChange.update({ where: { id: change.id }, data: { status: 'APPROVED', decidedAt: now } });
    await audit(tx, orgCtx, booking, 'booking.change_approved', bookingId, {
      changeId: change.id,
      start: utcToWallTime(p.startsAt, TIME_ZONE),
      ...price,
    });
  });
  return readOne(orgCtx, bookingId);
}

/** The provider rejects a change request (`booking:cancel`); the booking stays as it was and the held places go. */
export async function rejectBookingChange(
  ctx: AuthenticatedContext,
  bookingId: string,
  reason: string,
  expectedVersion?: number,
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:cancel');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    checkBookingVersion(booking, expectedVersion);
    const change = await discardPendingChange(tx, bookingId, 'REJECTED', reason, new Date());
    if (!change) throw noPendingChange();
    await tx.booking.update({ where: { id: bookingId }, data: { version: { increment: 1 } } });
    await audit(tx, orgCtx, booking, 'booking.change_rejected', bookingId, { changeId: change.id, reason });
  });
  return readOne(orgCtx, bookingId);
}

/** The agency takes back its change request (`booking:update`). */
export async function withdrawBookingChange(ctx: AuthenticatedContext, bookingId: string): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'AGENCY', 'booking:update');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    const change = await discardPendingChange(tx, bookingId, 'WITHDRAWN', null, new Date());
    if (!change) throw noPendingChange();
    await tx.booking.update({ where: { id: bookingId }, data: { version: { increment: 1 } } });
    await audit(tx, orgCtx, booking, 'booking.change_withdrawn', bookingId, { changeId: change.id });
  });
  return readOne(orgCtx, bookingId);
}

/** Staff record what happened (`booking:complete`, providers): a confirmed booking, on or after its start (BR-BKG-05). */
export async function markBookingOutcome(
  ctx: AuthenticatedContext,
  bookingId: string,
  outcome: 'COMPLETED' | 'NO_SHOW',
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:complete');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    if (booking.status !== 'CONFIRMED') throw notInState(booking.status, 'NOT_CONFIRMED');
    const now = new Date();
    if (booking.startsAt > now) {
      throw bookingError('INVALID_STATE_TRANSITION', 'This booking has not started yet.', 'NOT_STARTED');
    }
    await discardPendingChange(tx, bookingId, 'WITHDRAWN', 'BOOKING_CLOSED', now);
    // Nobody came: the resources are free for the rest of the slot. A completed booking keeps them until its end.
    if (outcome === 'NO_SHOW') await release(tx, booking, now);
    await tx.booking.update({ where: { id: bookingId }, data: { status: outcome, version: { increment: 1 } } });
    await audit(tx, orgCtx, booking, outcome === 'COMPLETED' ? 'booking.completed' : 'booking.no_show', bookingId, {
      from: 'CONFIRMED',
    });
  });
  return readOne(orgCtx, bookingId);
}

export type BookingHistoryEntry = {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  system: boolean;
  details: Record<string, unknown>;
};

/** What happened to a booking, as recorded in the caller's organization's audit log (`booking:read`). */
export async function getBookingHistory(ctx: AuthenticatedContext, bookingId: string): Promise<BookingHistoryEntry[]> {
  return bookingHistoryIn(await authorize(ctx, 'booking:read'), bookingId);
}

/** `getBookingHistory` for an already authorized organization context (also used under support access, SPR-011). */
export async function bookingHistoryIn(orgCtx: OrganizationContext, bookingId: string): Promise<BookingHistoryEntry[]> {
  await readOne(orgCtx, bookingId); // 404 unless visible to this organization
  const entries = await auditTrail(orgCtx.organization.organizationId, { type: 'booking', id: bookingId });
  const names = await userNames(entries.flatMap((e) => (e.actorUserId ? [e.actorUserId] : [])));
  return entries.map((e, index) => ({
    id: `${e.occurredAt.toISOString()}-${index}`,
    at: utcToWallTime(e.occurredAt, TIME_ZONE),
    action: e.action,
    actor: e.actorUserId ? (names.get(e.actorUserId) ?? null) : null,
    system: e.actorType === 'SYSTEM',
    details: e.changes ?? {},
  }));
}
