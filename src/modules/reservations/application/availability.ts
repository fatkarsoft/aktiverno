import { z } from 'zod';
import { db } from '@/infrastructure/database/client';
import { getActivity, getSellableActivity, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { activeProvider, authorizeForKind } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { daySlots, freeUnits } from '../domain/availability';
import { addDays, BOOKING_HORIZON_DAYS, isDate, isoWeekday } from '../domain/calendar';
import { busyWindows } from './busy';

/**
 * Availability (FR-AVL-01/02, ADR-0015/0016), computed from PostgreSQL only: the day's start times of an activity with
 * the resources (e.g. ATVs) of its pool still free for the whole booking. Bookings of every activity selling the same
 * pool and maintenance windows count. This is a read model: a booking re-checks everything under locks (BR-CAP-04).
 */

export const slotDaySchema = z.object({
  date: z.string().refine(isDate, 'A calendar date YYYY-MM-DD'),
  /** Editing this booking: its own resources count as free (it is visible to the caller, else 404). */
  bookingId: z.uuid().optional(),
});

export type SlotReason = 'NOT_ACTIVE' | 'NO_POOL' | 'CUTOFF_PASSED' | 'BEYOND_HORIZON' | 'FULL';
/** A start time of the day: `remaining` resources free for the whole booking. Wall times `YYYY-MM-DDTHH:mm`. */
export type SlotAvailability = {
  start: string;
  end: string;
  remaining: number;
  bookable: boolean;
  reason: SlotReason | null;
};

/** `agencyId`: set when an agency browses the provider. */
type Target = { organizationId: string; activity: ActivityView; agencyId?: string };

/** The provider's own activity (staff). */
const ownActivity = async (ctx: AuthenticatedContext, activityId: string): Promise<Target> => {
  const orgCtx = await authorizeForKind(ctx, 'PROVIDER', 'activity:read');
  return { organizationId: orgCtx.organization.organizationId, activity: await getActivity(orgCtx, activityId) };
};

/** An activity on sale at an active provider, seen by an agency (ADR-0012: every provider, no partnership). */
const agencyTarget = async (ctx: AuthenticatedContext, providerId: string, activityId: string): Promise<Target> => {
  const agencyCtx = await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  await activeProvider(providerId);
  return {
    organizationId: providerId,
    activity: await getSellableActivity(providerId, activityId),
    agencyId: agencyCtx.organization.organizationId,
  };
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
 * booking. E.g. 5 ATVs with 3 booked at 13:00 leaves 2 at 13:00.
 */
async function slotsOf(
  { organizationId, activity, agencyId }: Target,
  { date, bookingId }: z.infer<typeof slotDaySchema>,
): Promise<SlotAvailability[]> {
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
  const ranges = slots.map((slot) => ({
    start: wall(slot.start),
    end: wall(slot.end),
    range: {
      start: wallTimeToUtc(wall(slot.start), TIME_ZONE)!.getTime(),
      end: wallTimeToUtc(wall(slot.end), TIME_ZONE)!.getTime(),
    },
  }));
  const link = await db().activityPool.findFirst({
    where: { organizationId, activityId: activity.id },
    include: { pool: { select: { quantity: true, archivedAt: true } } },
  });
  const pool = link && !link.pool.archivedAt ? link : null;
  const busy = pool
    ? ((
        await busyWindows(
          db(),
          organizationId,
          [pool.poolId],
          new Date(ranges[0]!.range.start),
          new Date(ranges[ranges.length - 1]!.range.end),
          bookingId,
        )
      ).get(pool.poolId) ?? [])
    : [];
  const latest = Date.now() + activity.bookingCutoffMinutes * 60_000;
  const beyondHorizon = date > addDays(utcToWallTime(new Date(), TIME_ZONE).slice(0, 10), BOOKING_HORIZON_DAYS);
  return ranges.map(({ start, end, range }) => {
    const remaining = pool ? freeUnits(pool.pool.quantity, busy, range) : 0;
    const reason: SlotReason | null =
      activity.status !== 'ACTIVE'
        ? 'NOT_ACTIVE'
        : !pool
          ? 'NO_POOL'
          : range.start <= latest
            ? 'CUTOFF_PASSED'
            : beyondHorizon
              ? 'BEYOND_HORIZON'
              : remaining === 0
                ? 'FULL'
                : null;
    return { start, end, remaining, bookable: reason === null, reason };
  });
}
