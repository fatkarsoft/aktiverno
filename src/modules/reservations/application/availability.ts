import { z } from 'zod';
import { db } from '@/infrastructure/database/client';
import { getActivity, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeForKind } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import {
  freeUnits,
  occupancy,
  rentalIssues,
  sellableFromResources,
  sessionRemaining,
  type RentalIssue,
} from '../domain/availability';
import type { Window } from '../domain/capacity';
import { addDays, isoWeekday, SESSION_HORIZON_DAYS } from '../domain/schedule';
import { sessionRangeSchema } from './sessions';

/**
 * Availability (FR-AVL-01/02, SPR-005-T002), computed from PostgreSQL only: per session for SESSION-mode activities and
 * for a requested time range for RENTAL-mode activities. `remaining` counts participants for activities booked by
 * people and resources (e.g. ATVs) for activities booked by resource count; null = nothing limits it.
 * This is a read model: a booking re-checks everything under locks (BR-CAP-04, S6).
 */

const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const rentalQuerySchema = z
  .object({ start: z.string().regex(WALL), end: z.string().regex(WALL) })
  .refine((q) => q.start < q.end, { path: ['end'], message: 'end must be after start' });
export { sessionRangeSchema as availabilityRangeSchema };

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

/** Required pools of an activity with their quantity and the busy windows overlapping [from, to). */
async function resourcePicture(organizationId: string, activityId: string, from: number, to: number) {
  const requirements = await db().activityResourceRequirement.findMany({
    where: { organizationId, activityId },
    include: { pool: { select: { id: true, quantity: true, archivedAt: true } } },
  });
  const poolIds = requirements.map((r) => r.poolId);
  const windows = poolIds.length
    ? await db().resourceUnavailability.findMany({
        where: {
          organizationId,
          poolId: { in: poolIds },
          startsAt: { lt: new Date(to) },
          endsAt: { gt: new Date(from) },
        },
        select: { poolId: true, startsAt: true, endsAt: true, quantity: true },
      })
    : [];
  // Allocations of bookings join these windows in S6 (BR-CAP-01).
  const busy = new Map<string, Window[]>();
  for (const w of windows) {
    const list = busy.get(w.poolId) ?? [];
    list.push({ start: w.startsAt.getTime(), end: w.endsAt.getTime(), quantity: w.quantity });
    busy.set(w.poolId, list);
  }
  return (range: { start: number; end: number }) =>
    requirements.map((r) => ({
      mode: r.mode,
      quantity: r.quantity,
      groupSize: r.groupSize,
      free: r.pool.archivedAt ? 0 : freeUnits(r.pool.quantity, busy.get(r.poolId) ?? [], range),
    }));
}

const loadActivity = async (ctx: AuthenticatedContext, activityId: string) => {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  return { orgCtx, activity: await getActivity(orgCtx, activityId) };
};

const latestStart = (activity: ActivityView) => Date.now() + activity.effectiveBookingCutoffMinutes * 60_000;

/** Remaining capacity of each session starting on the given days. */
export async function sessionAvailability(
  ctx: AuthenticatedContext,
  activityId: string,
  range: z.infer<typeof sessionRangeSchema>,
): Promise<SessionAvailability[]> {
  const { orgCtx, activity } = await loadActivity(ctx, activityId);
  if (activity.bookingMode !== 'SESSION') {
    throw new AppError('CONFLICT', 'This activity is rented by time range.', {
      extensions: { reason: 'NOT_SESSION_MODE' },
    });
  }
  const organizationId = orgCtx.organization.organizationId;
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
  const { orgCtx, activity } = await loadActivity(ctx, activityId);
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
  const freeIn = await resourcePicture(orgCtx.organization.organizationId, activityId, range.start, range.end);
  const remaining = sellableFromResources(activity.bookingUnit, freeIn(range));
  if (remaining === 0) reasons.push('FULL');
  return { start: query.start, end: query.end, remaining, bookable: reasons.length === 0, reasons };
}
