import { z } from 'zod';
import { db } from '@/infrastructure/database/client';
import { listActivities } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorize, organizationNames } from '@/modules/organizations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { bookingNumberOf } from '../domain/booking';
import { addDays } from '../domain/schedule';
import { bookingInclude, countPendingBookings, scopeOf, searchConditions, toViews, type BookingView } from './bookings';

/**
 * Start pages (S10, PRD §12): what a provider runs today (sessions with occupancy, the next bookings, requests to decide)
 * and what an agency has coming up. Read-only summaries over the caller's own bookings (`booking:read`).
 */
export type DayCount = { date: string; bookings: number; people: number; units: number };

export type SessionToday = {
  id: string;
  activityId: string;
  activityName: string;
  start: string;
  end: string;
  capacity: number | null;
  booked: number;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
};

export type ProviderDashboard = {
  kind: 'PROVIDER';
  today: string;
  todayBookings: number;
  todayPeople: number;
  todayUnits: number;
  /** Confirmed and completed bookings starting today, in minor units (TRY). */
  todayRevenueMinor: number;
  pendingDecisions: number;
  sessions: SessionToday[];
  /** Pending or confirmed bookings of today that have not ended, soonest first (at most 8). */
  next: BookingView[];
  week: DayCount[];
};

export type AgencyDashboard = {
  kind: 'AGENCY';
  today: string;
  /** Pending or confirmed bookings in the next 7 days. */
  upcomingBookings: number;
  /** Requests still waiting for providers: pending bookings and change requests. */
  waiting: number;
  next: BookingView[];
  week: DayCount[];
};

export type Dashboard = ProviderDashboard | AgencyDashboard;

const ACTIVE = ['PENDING', 'CONFIRMED', 'COMPLETED'] as const;
const dayStart = (date: string) => wallTimeToUtc(`${date}T00:00`, TIME_ZONE)!;

/** Bookings per day for the next 7 days (organization time zone), cancelled and no-show bookings left out. */
async function weekOf(scope: ReturnType<typeof scopeOf>, today: string): Promise<DayCount[]> {
  const rows = await db().booking.findMany({
    where: {
      ...scope,
      status: { in: [...ACTIVE] },
      startsAt: { gte: dayStart(today), lt: dayStart(addDays(today, 7)) },
    },
    select: { startsAt: true, participants: true, units: true },
  });
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), bookings: 0, people: 0, units: 0 }));
  for (const r of rows) {
    const day = days.find((d) => d.date === utcToWallTime(r.startsAt, TIME_ZONE).slice(0, 10));
    if (!day) continue;
    day.bookings += 1;
    day.people += r.participants;
    day.units += r.units;
  }
  return days;
}

export async function getDashboard(ctx: AuthenticatedContext): Promise<Dashboard> {
  const orgCtx = await authorize(ctx, 'booking:read');
  const scope = scopeOf(orgCtx);
  const now = new Date();
  const today = utcToWallTime(now, TIME_ZONE).slice(0, 10);
  const todayRange = { gte: dayStart(today), lt: dayStart(addDays(today, 1)) };

  if (orgCtx.organization.kind === 'AGENCY') {
    const nextWeek = { gte: now, lt: dayStart(addDays(today, 7)) };
    const [upcomingBookings, waiting, nextRows, week] = await Promise.all([
      db().booking.count({ where: { ...scope, status: { in: ['PENDING', 'CONFIRMED'] }, startsAt: nextWeek } }),
      db().booking.count({
        where: {
          ...scope,
          startsAt: { gt: now },
          OR: [
            { status: 'PENDING', holdExpiresAt: { gt: now } },
            { status: 'CONFIRMED', changes: { some: { status: 'PENDING', holdExpiresAt: { gt: now } } } },
          ],
        },
      }),
      db().booking.findMany({
        where: { ...scope, status: { in: ['PENDING', 'CONFIRMED'] }, startsAt: nextWeek },
        include: bookingInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 8,
      }),
      weekOf(scope, today),
    ]);
    return { kind: 'AGENCY', today, upcomingBookings, waiting, next: await toViews(nextRows), week };
  }

  const organizationId = orgCtx.organization.organizationId;
  const [todayRows, nextRows, sessions, activities, pendingDecisions, week] = await Promise.all([
    db().booking.findMany({
      where: { ...scope, status: { in: [...ACTIVE] }, startsAt: todayRange },
      select: { status: true, participants: true, units: true, totalMinor: true },
    }),
    db().booking.findMany({
      where: { ...scope, status: { in: ['PENDING', 'CONFIRMED'] }, startsAt: todayRange, endsAt: { gt: now } },
      include: bookingInclude,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 8,
    }),
    db().activitySession.findMany({
      where: { organizationId, startsAt: todayRange, status: { not: 'CANCELLED' } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 100,
    }),
    orgCtx.permissions.includes('activity:read') ? listActivities(ctx) : Promise.resolve([]),
    countPendingBookings(ctx),
    weekOf(scope, today),
  ]);
  const byId = new Map(activities.map((a) => [a.id, a]));
  return {
    kind: 'PROVIDER',
    today,
    todayBookings: todayRows.length,
    todayPeople: todayRows.reduce((sum, r) => sum + r.participants, 0),
    todayUnits: todayRows.reduce((sum, r) => sum + r.units, 0),
    todayRevenueMinor: todayRows.filter((r) => r.status !== 'PENDING').reduce((sum, r) => sum + (r.totalMinor ?? 0), 0),
    pendingDecisions,
    sessions: sessions.map((s) => ({
      id: s.id,
      activityId: s.activityId,
      activityName: byId.get(s.activityId)?.name ?? '—',
      start: utcToWallTime(s.startsAt, TIME_ZONE),
      end: utcToWallTime(s.endsAt, TIME_ZONE),
      capacity: s.capacityCap ?? byId.get(s.activityId)?.sessionCapacity ?? null,
      booked: s.bookedSeats,
      status: s.status,
    })),
    next: await toViews(nextRows),
    week,
  };
}

export type BookingParty = { id: string; name: string };

/**
 * Filter options for booking lists (S10): providers get the agencies they have bookings from, agencies the providers they
 * booked with. Only organizations that appear in the caller's own bookings.
 */
export async function listBookingParties(ctx: AuthenticatedContext): Promise<BookingParty[]> {
  const orgCtx = await authorize(ctx, 'booking:read');
  const isAgency = orgCtx.organization.kind === 'AGENCY';
  const rows = await db().booking.findMany({
    where: { ...scopeOf(orgCtx), ...(isAgency ? {} : { agencyOrganizationId: { not: null } }) },
    distinct: [isAgency ? 'organizationId' : 'agencyOrganizationId'],
    select: { organizationId: true, agencyOrganizationId: true },
    take: 500,
  });
  const ids = rows.map((r) => (isAgency ? r.organizationId : r.agencyOrganizationId!));
  const names = await organizationNames(ids);
  return ids.map((id) => ({ id, name: names.get(id) ?? '—' })).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

export const bookingSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .max(60)
    .refine((text) => text.length >= 2 || bookingNumberOf(text) !== null),
});

/**
 * Quick search of the top bar (S10+): the caller's booking with that number (ADR-0015) or whose lead guest name contains
 * the text, newest
 * start first, at most 8. Unlike the list it is not limited to a date range.
 */
export async function searchBookings(ctx: AuthenticatedContext, query: z.input<typeof bookingSearchSchema>) {
  const orgCtx = await authorize(ctx, 'booking:read');
  const { q } = bookingSearchSchema.parse(query);
  const rows = await db().booking.findMany({
    where: {
      ...scopeOf(orgCtx),
      OR: searchConditions(q),
    },
    include: bookingInclude,
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    take: 8,
  });
  return toViews(rows);
}

export type Attention = { count: number; items: BookingView[] };

/**
 * The bell of the top bar: providers — agency requests and change requests waiting for their decision; agencies — their
 * requests still waiting for providers. Live holds only, soonest deadline first, at most 8 items (ranked among the first
 * 500 by start; more open requests than that are not expected).
 */
export async function getAttention(ctx: AuthenticatedContext): Promise<Attention> {
  const orgCtx = await authorize(ctx, 'booking:read');
  const now = new Date();
  const where = {
    ...scopeOf(orgCtx),
    OR: [
      { status: 'PENDING' as const, holdExpiresAt: { gt: now } },
      { status: 'CONFIRMED' as const, changes: { some: { status: 'PENDING' as const, holdExpiresAt: { gt: now } } } },
    ],
  };
  // Most urgent first: the deadline of the open request (the booking's hold, or its change request's hold).
  const rows = await db().booking.findMany({
    where,
    include: bookingInclude,
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: 500,
  });
  const deadline = (r: (typeof rows)[number]) =>
    (r.status === 'PENDING' ? r.holdExpiresAt : r.changes[0]?.holdExpiresAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const urgent = [...rows].sort((a, b) => deadline(a) - deadline(b)).slice(0, 8);
  return { count: rows.length < 500 ? rows.length : await db().booking.count({ where }), items: await toViews(urgent) };
}
