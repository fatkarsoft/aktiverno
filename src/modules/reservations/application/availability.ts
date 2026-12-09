import { z } from 'zod';
import { db } from '@/infrastructure/database/client';
import { getActivity, getSellableActivity, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { activeProvider, authorizeForKind } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import {
  daySlots,
  freeUnits,
  occupancy,
  rentalIssues,
  sellableFromResources,
  sessionRemaining,
  type RentalIssue,
} from '../domain/availability';
import { addDays, isDate, isoWeekday, SESSION_HORIZON_DAYS } from '../domain/schedule';
import { busyWindows } from './busy';
import { sessionRangeSchema } from './sessions';

/**
 * Availability (FR-AVL-01/02, SPR-005-T002), computed from PostgreSQL only: per session for SESSION-mode activities and
 * for a requested time range for RENTAL-mode activities. `remaining` counts participants for activities booked by
 * people and resources (e.g. ATVs) for activities booked by resource count; null = nothing limits it.
 * This is a read model: a booking re-checks everything under locks (BR-CAP-04).
 */

const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const rentalQuerySchema = z
  .object({ start: z.string().regex(WALL), end: z.string().regex(WALL) })
  .refine((q) => q.start < q.end, { path: ['end'], message: 'end must be after start' });
export { sessionRangeSchema as availabilityRangeSchema };
export const slotDaySchema = z.object({
  date: z.string().refine(isDate, 'A calendar date YYYY-MM-DD'),
  /** Editing this booking: its own vehicles count as free (it is visible to the caller, else 404). */
  bookingId: z.uuid().optional(),
});

export type SessionUnavailableReason = 'NOT_ACTIVE' | 'CLOSED' | 'CANCELLED' | 'CUTOFF_PASSED' | 'FULL';
export type SessionAvailability = {
  sessionId: string;
  start: string;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
  remaining: number | null;
  bookable: boolean;
  reason: SessionUnavailableReason | null;
};

export type RentalReason = RentalIssue | 'NOT_ACTIVE' | 'CUTOFF_PASSED' | 'BEYOND_HORIZON' | 'FULL';
export type RentalAvailability = {
  start: string;
  end: string;
  remaining: number | null;
  bookable: boolean;
  reasons: RentalReason[];
};

/** Required pools of an activity with their quantity and what occupies them in [from, to) (maintenance + bookings). */
async function resourcePicture(
  organizationId: string,
  activityId: string,
  from: number,
  to: number,
  excludeBookingId?: string,
) {
  const requirements = await db().activityResourceRequirement.findMany({
    where: { organizationId, activityId },
    include: { pool: { select: { id: true, quantity: true, archivedAt: true } } },
  });
  const busy = await busyWindows(
    db(),
    organizationId,
    requirements.map((r) => r.poolId),
    new Date(from),
    new Date(to),
    excludeBookingId,
  );
  return (range: { start: number; end: number }) =>
    requirements.map((r) => ({
      mode: r.mode,
      quantity: r.quantity,
      groupSize: r.groupSize,
      free: r.pool.archivedAt ? 0 : freeUnits(r.pool.quantity, busy.get(r.poolId) ?? [], range),
    }));
}

/** `agencyId`: set when an agency browses the provider. */
type Target = { organizationId: string; activity: ActivityView; agencyId?: string };

/** The provider's own activity (staff). */
const ownActivity = async (ctx: AuthenticatedContext, activityId: string): Promise<Target> => {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  return { organizationId: orgCtx.organization.organizationId, activity: await getActivity(orgCtx, activityId) };
};

/** An activity on sale at an active provider, seen by an agency (ADR-0012: every provider, no partnership). */
export const agencyTarget = async (
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
): Promise<Target> => {
  const agencyCtx = await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  await activeProvider(providerId);
  return {
    organizationId: providerId,
    activity: await getSellableActivity(providerId, activityId),
    agencyId: agencyCtx.organization.organizationId,
  };
};

const latestStart = (activity: ActivityView) => Date.now() + activity.effectiveBookingCutoffMinutes * 60_000;

/** Remaining capacity of each session starting on the given days. */
export async function sessionAvailability(
  ctx: AuthenticatedContext,
  activityId: string,
  range: z.infer<typeof sessionRangeSchema>,
): Promise<SessionAvailability[]> {
  return sessionsOf(await ownActivity(ctx, activityId), range);
}

/** `sessionAvailability` for an agency browsing a provider (S7). Closed and cancelled times are not shown. */
export async function agencySessionAvailability(
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
  range: z.infer<typeof sessionRangeSchema>,
): Promise<SessionAvailability[]> {
  const sessions = await sessionsOf(await agencyTarget(ctx, providerId, activityId), range);
  return sessions.filter((s) => s.status === 'OPEN');
}

async function sessionsOf(
  { organizationId, activity }: Target,
  range: z.infer<typeof sessionRangeSchema>,
): Promise<SessionAvailability[]> {
  const activityId = activity.id;
  if (activity.bookingMode !== 'SESSION') {
    throw new AppError('CONFLICT', 'This activity is rented by time range.', {
      extensions: { reason: 'NOT_SESSION_MODE' },
    });
  }
  const from = wallTimeToUtc(`${range.from}T00:00`, TIME_ZONE)!;
  const to = wallTimeToUtc(`${addDays(range.to, 1)}T00:00`, TIME_ZONE)!;
  const sessions = await db().activitySession.findMany({
    where: { organizationId, activityId, startsAt: { gte: from, lt: to } },
    orderBy: { startsAt: 'asc' },
  });
  if (sessions.length === 0) return [];
  const span = occupancy(
    sessions[0]!.startsAt.getTime(),
    Math.max(...sessions.map((s) => s.endsAt.getTime())),
    activity.preparationMinutes,
    activity.bufferMinutes,
  );
  const freeIn = await resourcePicture(organizationId, activityId, span.start, span.end);
  const byPeople = activity.bookingUnit === 'PARTICIPANT';
  return sessions.map((session) => {
    const range = occupancy(
      session.startsAt.getTime(),
      session.endsAt.getTime(),
      activity.preparationMinutes,
      activity.bufferMinutes,
    );
    const fromResources = sellableFromResources(activity.bookingUnit, freeIn(range));
    const remaining = byPeople
      ? sessionRemaining(session.capacityCap ?? activity.sessionCapacity, session.bookedSeats, fromResources)
      : fromResources;
    const reason: SessionUnavailableReason | null =
      activity.status !== 'ACTIVE'
        ? 'NOT_ACTIVE'
        : session.status === 'CANCELLED'
          ? 'CANCELLED'
          : session.status === 'CLOSED'
            ? 'CLOSED'
            : session.startsAt.getTime() <= latestStart(activity)
              ? 'CUTOFF_PASSED'
              : remaining === 0
                ? 'FULL'
                : null;
    return {
      sessionId: session.id,
      start: utcToWallTime(session.startsAt, TIME_ZONE),
      status: session.status,
      remaining,
      bookable: reason === null,
      reason,
    };
  });
}

/** What can be rented for a requested range (wall times in the organization's time zone, same day or until 24:00). */
export async function rentalAvailability(
  ctx: AuthenticatedContext,
  activityId: string,
  query: z.infer<typeof rentalQuerySchema>,
): Promise<RentalAvailability> {
  return rentalOf(await ownActivity(ctx, activityId), query);
}

/** `rentalAvailability` for an agency browsing a provider (S7). */
export async function agencyRentalAvailability(
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
  query: z.infer<typeof rentalQuerySchema>,
): Promise<RentalAvailability> {
  return rentalOf(await agencyTarget(ctx, providerId, activityId), query);
}

async function rentalOf(
  { organizationId, activity }: Target,
  query: z.infer<typeof rentalQuerySchema>,
): Promise<RentalAvailability> {
  if (activity.bookingMode !== 'RENTAL') {
    throw new AppError('CONFLICT', 'This activity is sold in sessions.', { extensions: { reason: 'NOT_RENTAL_MODE' } });
  }
  const startsAt = wallTimeToUtc(query.start, TIME_ZONE);
  const endsAt = wallTimeToUtc(query.end, TIME_ZONE);
  if (!startsAt || !endsAt || endsAt <= startsAt) {
    throw new AppError('VALIDATION_FAILED', 'Invalid time range.', {
      errors: [{ pointer: '/start', code: 'INVALID' }],
    });
  }
  const date = query.start.slice(0, 10);
  const reasons: RentalReason[] = rentalIssues(
    {
      minMinutes: activity.rentalMinMinutes,
      maxMinutes: activity.rentalMaxMinutes,
      stepMinutes: activity.rentalStepMinutes,
      openingHours: activity.openingHours,
    },
    query.start,
    query.end,
    isoWeekday(date),
  );
  if (activity.status !== 'ACTIVE') reasons.unshift('NOT_ACTIVE');
  if (startsAt.getTime() <= latestStart(activity)) reasons.push('CUTOFF_PASSED');
  if (date > addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), SESSION_HORIZON_DAYS)) {
    reasons.push('BEYOND_HORIZON');
  }
  const range = occupancy(startsAt.getTime(), endsAt.getTime(), activity.preparationMinutes, activity.bufferMinutes);
  const freeIn = await resourcePicture(organizationId, activity.id, range.start, range.end);
  const remaining = sellableFromResources(activity.bookingUnit, freeIn(range));
  if (remaining === 0) reasons.push('FULL');
  return { start: query.start, end: query.end, remaining, bookable: reasons.length === 0, reasons };
}

export type SlotReason = 'NOT_ACTIVE' | 'CUTOFF_PASSED' | 'BEYOND_HORIZON' | 'FULL';
/** A start time of the day (ADR-0015): `remaining` resources (e.g. ATVs) free for the whole booking. */
export type SlotAvailability = {
  start: string;
  end: string;
  remaining: number | null;
  bookable: boolean;
  reason: SlotReason | null;
};

/** The day's start times of an activity with their free resources (staff). */
export async function slotAvailability(
  ctx: AuthenticatedContext,
  activityId: string,
  query: z.infer<typeof slotDaySchema>,
): Promise<SlotAvailability[]> {
  return slotsOf(await ownActivity(ctx, activityId), query);
}

/** `slotAvailability` for an agency browsing a provider. Times past the booking cut-off are left out. */
export async function agencySlotAvailability(
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
  query: z.infer<typeof slotDaySchema>,
): Promise<SlotAvailability[]> {
  const slots = await slotsOf(await agencyTarget(ctx, providerId, activityId), query);
  return slots.filter((s) => s.reason !== 'CUTOFF_PASSED');
}

/**
 * Start times every `durationMinutes` within the day's opening hours; for each, the resources free during the whole
 * occupied range (bookings of any activity sharing the pool and maintenance count). E.g. 5 ATVs with 3 booked at 13:00
 * leaves 2 at 13:00. A read model: booking re-checks under locks.
 */
async function slotsOf(
  { organizationId, activity, agencyId }: Target,
  { date, bookingId }: z.infer<typeof slotDaySchema>,
): Promise<SlotAvailability[]> {
  if (activity.bookingMode !== 'RENTAL') {
    throw new AppError('CONFLICT', 'This activity is sold in sessions.', { extensions: { reason: 'NOT_RENTAL_MODE' } });
  }
  // Editing a booking: only one of this activity that the caller can see (the provider's, or the agency's own).
  if (bookingId) {
    const own = await db().booking.findFirst({
      where: {
        id: bookingId,
        organizationId,
        activityId: activity.id,
        ...(agencyId ? { agencyOrganizationId: agencyId } : {}),
      },
      select: { id: true },
    });
    if (!own) throw new AppError('NOT_FOUND', 'Booking not found.');
  }
  const slots = daySlots(activity.openingHours, isoWeekday(date), activity.durationMinutes);
  if (slots.length === 0) return [];
  const wall = (time: string) => (time === '24:00' ? `${addDays(date, 1)}T00:00` : `${date}T${time}`);
  const ranges = slots.map((slot) => {
    const start = wallTimeToUtc(wall(slot.start), TIME_ZONE)!.getTime();
    const end = wallTimeToUtc(wall(slot.end), TIME_ZONE)!.getTime();
    return { slot, start, range: occupancy(start, end, activity.preparationMinutes, activity.bufferMinutes) };
  });
  const freeIn = await resourcePicture(
    organizationId,
    activity.id,
    Math.min(...ranges.map((r) => r.range.start)),
    Math.max(...ranges.map((r) => r.range.end)),
    bookingId,
  );
  const beyondHorizon = date > addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), SESSION_HORIZON_DAYS);
  return ranges.map(({ slot, start, range }) => {
    const remaining = sellableFromResources(activity.bookingUnit, freeIn(range));
    const reason: SlotReason | null =
      activity.status !== 'ACTIVE'
        ? 'NOT_ACTIVE'
        : start <= latestStart(activity)
          ? 'CUTOFF_PASSED'
          : beyondHorizon
            ? 'BEYOND_HORIZON'
            : remaining === 0
              ? 'FULL'
              : null;
    return { start: wall(slot.start), end: wall(slot.end), remaining, bookable: reason === null, reason };
  });
}
