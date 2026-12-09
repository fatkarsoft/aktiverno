import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { auditTrail } from '@/modules/audit';
import { readActivityForBooking, type ActivityView } from '@/modules/catalog';
import { userNames, type AuthenticatedContext } from '@/modules/identity';
import { authorize, authorizeForKind, type OrganizationContext } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { occupancy } from '../domain/availability';
import { agencyMayCancel, enteredPrice, holdExpiry } from '../domain/booking';
import {
  audit,
  bookingError,
  changeLines,
  createBookingSchema,
  discardPendingChange,
  lockBooking,
  lockBookingSessions,
  lockSessions,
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
  type ChangeLine,
  type Credit,
  type LockedBooking,
  type Plan,
  type Quote,
  type SlotInput,
} from './bookings';

/**
 * Booking lifecycle after creation (S8, BR-BKG-05/06/08). Owner decisions 2026-12-09:
 * - Staff modify any pending or confirmed booking directly. Prices are the provider's (ADR-0014): a booking priced per
 *   resource / per person follows the new count unless a new price is given; one priced by total keeps its total. The
 *   old places are released and the new ones taken in one transaction: if they do not fit, nothing changes (BR-BKG-06).
 * - Agencies change guest details directly. A change of time or amounts on a pending request is applied (it stays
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
export const changeSlotSchema = modifyBookingSchema.pick({
  sessionId: true,
  start: true,
  end: true,
  lines: true,
  units: true,
});

const slotKeys = ['sessionId', 'start', 'end', 'lines', 'units'] as const;
const changesSlot = (input: Partial<Record<(typeof slotKeys)[number], unknown>>) =>
  slotKeys.some((k) => input[k] !== undefined);
const slotOf = (booking: LockedBooking, input: Partial<SlotInput>): SlotInput => ({
  activityId: booking.activityId,
  ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
  ...(input.start !== undefined ? { start: input.start } : {}),
  ...(input.end !== undefined ? { end: input.end } : {}),
  ...(input.lines !== undefined ? { lines: input.lines } : {}),
  ...(input.units !== undefined ? { units: input.units } : {}),
});

const precondition = (booking: LockedBooking, expectedVersion: number | undefined) => {
  if (expectedVersion !== undefined && booking.version !== expectedVersion) {
    throw new AppError('PRECONDITION_FAILED', 'This booking was changed meanwhile. Reload and try again.', {
      extensions: { reason: 'VERSION_MISMATCH', version: booking.version },
    });
  }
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
    lines?: ChangeLine[];
    /** A price the provider entered with this change; otherwise see `priceAfter`. */
    price?: Price | null;
    participants?: number;
    holdExpiresAt?: Date | null;
  },
) {
  const lines =
    opts.lines ??
    p.lines.map((l) => ({
      categoryCode: l.categoryCode,
      categoryName: l.categoryName,
      quantity: l.quantity,
      capacityWeight: l.capacityWeight,
    }));
  const participants = p.participants || (opts.participants ?? booking.participants);
  const price = checkedTotal(opts.price ?? priceAfter(booking, { units: p.units, participants }));
  await tx.bookingLine.deleteMany({ where: { bookingId: booking.id } });
  await tx.bookingLine.createMany({ data: lines.map((l) => ({ id: uuidv7(), bookingId: booking.id, ...l })) });
  if (p.allocations.length > 0) {
    await tx.resourceAllocation.createMany({
      data: p.allocations.map((a) => ({
        id: uuidv7(),
        organizationId: booking.organizationId,
        bookingId: booking.id,
        poolId: a.poolId,
        quantity: a.quantity,
        startsAt: new Date(p.range.start),
        endsAt: new Date(p.range.end),
      })),
    });
  }
  if (p.session && p.seats > 0) {
    await tx.activitySession.update({ where: { id: p.session.id }, data: { bookedSeats: { increment: p.seats } } });
  }
  await tx.booking.update({
    where: { id: booking.id },
    data: {
      sessionId: p.session?.id ?? null,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      seats: p.seats,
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
 * The price after a new count when the provider entered none (ADR-0014): a price per resource / per person follows the
 * count; a total stays as it was; an unpriced agency request stays unpriced.
 */
const priceAfter = (booking: LockedBooking, counts: { units: number; participants: number }): Price =>
  booking.unitPriceMinor !== null && booking.totalMinor !== null
    ? { unitPriceMinor: booking.unitPriceMinor, totalMinor: booking.unitPriceMinor * priceBasis(counts) }
    : { unitPriceMinor: booking.unitPriceMinor, totalMinor: booking.totalMinor };

const priceTouched = (input: { unitPriceMinor?: unknown; totalMinor?: unknown }) =>
  input.unitPriceMinor !== undefined || input.totalMinor !== undefined;

const guestData = (input: ModifyInput, byAgency: boolean, booking: LockedBooking) => ({
  // People count of bookings by resource count (informational); bookings by people derive it from their lines.
  ...(input.participants !== undefined && booking.units > 0 ? { participants: input.participants } : {}),
  ...(input.leadGuestName !== undefined ? { leadGuestName: input.leadGuestName } : {}),
  ...(input.leadGuestPhone !== undefined ? { leadGuestPhone: input.leadGuestPhone } : {}),
  ...(input.pickupInfo !== undefined ? { pickupInfo: input.pickupInfo ?? null } : {}),
  ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
  // The agency reference belongs to the agency; staff leave it as it is.
  ...(byAgency && input.agencyReference !== undefined ? { agencyReference: input.agencyReference ?? null } : {}),
});

/** Seats and same-range units the booking holds now, credited to its own change request. */
async function creditOf(tx: TransactionClient, booking: LockedBooking, activity: ActivityView): Promise<Credit> {
  const range = occupancy(
    booking.startsAt.getTime(),
    booking.endsAt.getTime(),
    activity.preparationMinutes,
    activity.bufferMinutes,
  );
  const own = await tx.resourceAllocation.findMany({
    where: { bookingId: booking.id, changeId: null, releasedAt: null },
  });
  const perPool = new Map<string, number>();
  for (const a of own) {
    if (a.startsAt.getTime() === range.start && a.endsAt.getTime() === range.end) {
      perPool.set(a.poolId, (perPool.get(a.poolId) ?? 0) + a.quantity);
    }
  }
  return { sessionId: booking.sessionId, seats: booking.seats, range, perPool };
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
  input: Partial<SlotInput>,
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
      !agencyMayCancel(
        'CONFIRMED',
        now.getTime(),
        booking.startsAt.getTime(),
        activity.effectiveCancellationCutoffMinutes,
      )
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
  const slot = slotOf(booking, input);
  if (path === 'APPLY') {
    await lockSessions(tx, [booking.sessionId, slot.sessionId]);
    await release(tx, booking, now);
    return { path, activity, p: await plan(tx, booking.organizationId, slot) };
  }
  await lockSessions(tx, [booking.sessionId, slot.sessionId]);
  return {
    path,
    activity,
    p: await plan(tx, booking.organizationId, slot, await creditOf(tx, booking, activity)),
  };
}

/**
 * Modify a booking (`booking:update`). Guest details change directly. A new time or new amounts (all slot fields sent
 * together) are applied at once, except an agency's change of a confirmed booking, which becomes a change request.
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
    precondition(booking, input.expectedVersion);
    const now = new Date();
    assertOpen(booking, now);
    if (input.participants !== undefined && booking.units === 0 && !changesSlot(input)) {
      throw new AppError('VALIDATION_FAILED', 'The number of people follows the participant lines.', {
        errors: [{ pointer: '/participants', code: 'PARTICIPANTS_FROM_LINES' }],
        extensions: { reason: 'PARTICIPANTS_FROM_LINES' },
      });
    }
    const guest = guestData(input, byAgency, booking);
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
    if (!changesSlot(input)) {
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
    const price = priceFor({
      units: p.units,
      participants: p.participants || (input.participants ?? booking.participants),
    });
    if (path === 'APPLY') {
      const holdExpiresAt =
        booking.status === 'PENDING'
          ? new Date(
              Math.min(
                booking.holdExpiresAt!.getTime(),
                p.startsAt.getTime() - activity.effectiveBookingCutoffMinutes * 60_000,
              ),
            )
          : undefined;
      await applySlot(tx, booking, p, { price, participants: input.participants, holdExpiresAt });
      if (fields.length > 0) await tx.booking.update({ where: { id: bookingId }, data: guest });
      await audit(tx, orgCtx, booking, 'booking.modified', bookingId, {
        from: { start: utcToWallTime(booking.startsAt, TIME_ZONE), seats: booking.seats, units: booking.units },
        to: { start: utcToWallTime(p.startsAt, TIME_ZONE), seats: p.seats, units: p.units },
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
        holdExpiry(now.getTime(), p.startsAt.getTime(), activity.effectiveBookingCutoffMinutes),
        booking.startsAt.getTime(),
      ),
    );
    const lines: ChangeLine[] = p.lines.map((l) => ({
      categoryCode: l.categoryCode,
      categoryName: l.categoryName,
      quantity: l.quantity,
      capacityWeight: l.capacityWeight,
    }));
    await tx.bookingChange.create({
      data: {
        id: changeId,
        bookingId,
        organizationId: booking.organizationId,
        agencyOrganizationId: booking.agencyOrganizationId!,
        status: 'PENDING',
        sessionId: p.session?.id ?? null,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        seats: p.seats,
        units: p.units,
        participants: p.participants || (input.participants ?? booking.participants),
        heldSeats: p.heldSeats,
        lines: lines as unknown as Prisma.InputJsonValue,
        holdExpiresAt,
        createdByUserId: orgCtx.user.id,
      },
    });
    if (p.extraAllocations.length > 0) {
      await tx.resourceAllocation.createMany({
        data: p.extraAllocations.map((a) => ({
          id: uuidv7(),
          organizationId: booking.organizationId,
          bookingId,
          changeId,
          poolId: a.poolId,
          quantity: a.quantity,
          startsAt: new Date(p.range.start),
          endsAt: new Date(p.range.end),
        })),
      });
    }
    if (p.session && p.heldSeats > 0) {
      await tx.activitySession.update({
        where: { id: p.session.id },
        data: { bookedSeats: { increment: p.heldSeats } },
      });
    }
    await tx.booking.update({ where: { id: bookingId }, data: { ...guest, version: { increment: 1 } } });
    await audit(tx, orgCtx, booking, 'booking.change_requested', bookingId, {
      changeId,
      start: utcToWallTime(p.startsAt, TIME_ZONE),
      seats: p.seats,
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
    const now = new Date();
    const change = await tx.bookingChange.findFirst({ where: { bookingId, status: 'PENDING' } });
    if (!change || booking.status !== 'CONFIRMED') throw noPendingChange();
    assertOpen(booking, now);
    if (change.holdExpiresAt <= now) {
      throw bookingError('INVALID_STATE_TRANSITION', 'The change request has expired.', 'HOLD_EXPIRED');
    }
    const activity = await readActivityForBooking(tx, booking.organizationId, booking.activityId);
    await lockSessions(tx, [booking.sessionId, change.sessionId]);
    await release(tx, booking, now);
    await releaseChange(tx, change, now);
    // Only the line fields of today's model (requests filed before ADR-0014 also carried a unit price).
    const lines = changeLines(change).map(({ categoryCode, categoryName, quantity, capacityWeight }) => ({
      categoryCode,
      categoryName,
      quantity,
      capacityWeight,
    }));
    const slot: SlotInput = {
      activityId: booking.activityId,
      ...(activity.bookingMode === 'SESSION'
        ? { sessionId: change.sessionId! }
        : { start: utcToWallTime(change.startsAt, TIME_ZONE), end: utcToWallTime(change.endsAt, TIME_ZONE) }),
      ...(activity.bookingUnit === 'PARTICIPANT'
        ? { lines: lines.map((l) => ({ categoryCode: l.categoryCode!, quantity: l.quantity })) }
        : { units: change.units }),
    };
    const p = await plan(tx, booking.organizationId, slot);
    const counts = { units: p.units, participants: p.participants || change.participants };
    const price =
      enteredPrice(input, priceBasis(counts)) ?? (booking.unitPriceMinor !== null ? priceAfter(booking, counts) : null);
    if (!price) throw priceRequired();
    await applySlot(tx, booking, p, { lines, price, participants: change.participants });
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
): Promise<BookingView> {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'booking:cancel');
  await inTransaction(async (tx) => {
    const booking = await lockBooking(tx, orgCtx, bookingId);
    await lockBookingSessions(tx, booking);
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
    await lockBookingSessions(tx, booking);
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
    await lockBookingSessions(tx, booking);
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
