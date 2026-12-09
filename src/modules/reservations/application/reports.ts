import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import { activityNames, listActivities } from '@/modules/catalog';
import { requirePlatformAdmin, userNames, type AuthenticatedContext } from '@/modules/identity';
import { authorize, organizationNames, requireKind, type OrganizationContext } from '@/modules/organizations';
import { AppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { addDays } from '../domain/schedule';

/**
 * Reports (S12, FR-RPT, owner decisions 2026-12-09):
 * - Amounts belong to the **activity day** (booking start, Europe/Istanbul).
 * - Revenue: confirmed bookings are "expected", completed ones "realized"; pending, cancelled and no-show bookings are
 *   counted but carry no revenue.
 * - Occupancy (providers): time-slot capacity (seats of confirmed, completed and no-show bookings against the session
 *   capacity) and resource pools (daily peak of units in use, resource-hours).
 * - `report:read` sees the whole organization; `report:read-own` (sales staff) only the bookings they entered.
 */

/** A real calendar day `YYYY-MM-DD`. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Invalid date.');

export const REPORT_GROUPS = ['day', 'month', 'activity', 'party', 'staff'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const bookingReportSchema = z.object({
  from: day,
  to: day,
  groupBy: z.enum(REPORT_GROUPS).default('day'),
});

export const occupancyReportSchema = z.object({
  from: day,
  to: day,
  groupBy: z.enum(['day', 'activity']).default('day'),
});

export const bookingExportSchema = z.object({ from: day, to: day });

/** Longest report period (one year) and occupancy period (resource peaks are computed in memory). */
export const REPORT_MAX_DAYS = 366;
export const OCCUPANCY_MAX_DAYS = 92;
export const EXPORT_MAX_ROWS = 20_000;

export type ReportRow = {
  key: string;
  label: string;
  /** Confirmed, not yet completed: expected revenue. */
  confirmedCount: number;
  confirmedMinor: number;
  /** Completed: realized revenue. */
  completedCount: number;
  completedMinor: number;
  /** People and resources of confirmed and completed bookings. */
  people: number;
  units: number;
  pendingCount: number;
  cancelledCount: number;
  noShowCount: number;
};

export type BookingReport = {
  from: string;
  to: string;
  groupBy: ReportGroup;
  /** The caller's organization kind: `party` means agencies for providers and providers for agencies. */
  kind: 'PROVIDER' | 'AGENCY';
  /** True when only the caller's own entries are counted (`report:read-own`). */
  ownOnly: boolean;
  currency: string;
  rows: ReportRow[];
  totals: Omit<ReportRow, 'key' | 'label'>;
};

/** Report scope: which bookings the caller may count. */
type Scope = { orgCtx: OrganizationContext; ownOnly: boolean };

async function reportScope(ctx: AuthenticatedContext): Promise<Scope> {
  const orgCtx = await authorize(ctx);
  if (orgCtx.permissions.includes('report:read')) return { orgCtx, ownOnly: false };
  if (orgCtx.permissions.includes('report:read-own')) return { orgCtx, ownOnly: true };
  throw new AppError('FORBIDDEN', 'You do not have permission to do this.', {
    extensions: { permission: 'report:read' },
  });
}

/** Period bounds in UTC for days `from`..`to` (inclusive) in the platform time zone. */
function period(from: string, to: string, maxDays: number) {
  if (to < from || to > addDays(from, maxDays - 1)) {
    throw new AppError('VALIDATION_FAILED', `Choose a period of at most ${maxDays} days.`, {
      errors: [{ pointer: '/to', code: 'RANGE_INVALID' }],
    });
  }
  return {
    start: wallTimeToUtc(`${from}T00:00`, TIME_ZONE)!,
    end: wallTimeToUtc(`${addDays(to, 1)}T00:00`, TIME_ZONE)!,
  };
}

const scopeSql = ({ orgCtx, ownOnly }: Scope) => {
  const own = ownOnly ? Prisma.sql` AND created_by_user_id = ${orgCtx.user.id}` : Prisma.empty;
  return orgCtx.organization.kind === 'AGENCY'
    ? Prisma.sql`agency_organization_id = ${orgCtx.organization.organizationId}${own}`
    : Prisma.sql`organization_id = ${orgCtx.organization.organizationId}${own}`;
};

/** Agency bookings of a provider are entered by agency staff: providers see them as one "agency requests" group. */
const AGENCY_ENTRIES = 'agency';
const DIRECT = 'direct';

function keySql(group: ReportGroup, kind: 'PROVIDER' | 'AGENCY') {
  switch (group) {
    case 'day':
      return Prisma.sql`to_char(starts_at AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM-DD')`;
    case 'month':
      return Prisma.sql`to_char(starts_at AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM')`;
    case 'activity':
      return Prisma.sql`activity_id::text`;
    case 'party':
      return kind === 'AGENCY' ? Prisma.sql`organization_id` : Prisma.sql`coalesce(agency_organization_id, ${DIRECT})`;
    case 'staff':
      return kind === 'AGENCY'
        ? Prisma.sql`created_by_user_id`
        : Prisma.sql`CASE WHEN agency_organization_id IS NULL THEN created_by_user_id ELSE ${AGENCY_ENTRIES} END`;
  }
}

type SqlRow = {
  key: string;
  confirmed_count: number;
  // Sums of amounts can pass 2^31 minor units over a year: bigint in SQL, a safe JS number after conversion.
  confirmed_minor: bigint;
  completed_count: number;
  completed_minor: bigint;
  people: number;
  units: number;
  pending_count: number;
  cancelled_count: number;
  no_show_count: number;
};

const emptyTotals = (): BookingReport['totals'] => ({
  confirmedCount: 0,
  confirmedMinor: 0,
  completedCount: 0,
  completedMinor: 0,
  people: 0,
  units: 0,
  pendingCount: 0,
  cancelledCount: 0,
  noShowCount: 0,
});

/** Bookings and revenue of a period, grouped (S12-T001). */
export async function bookingReport(
  ctx: AuthenticatedContext,
  query: z.input<typeof bookingReportSchema>,
): Promise<BookingReport> {
  const scope = await reportScope(ctx);
  const q = bookingReportSchema.parse(query);
  const { start, end } = period(q.from, q.to, REPORT_MAX_DAYS);
  const kind = scope.orgCtx.organization.kind;
  const key = keySql(q.groupBy, kind);
  const rows = await db().$queryRaw<SqlRow[]>(Prisma.sql`
    SELECT ${key} AS key,
      count(*) FILTER (WHERE status = 'CONFIRMED')::int AS confirmed_count,
      coalesce(sum(total_minor) FILTER (WHERE status = 'CONFIRMED'), 0)::bigint AS confirmed_minor,
      count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_count,
      coalesce(sum(total_minor) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS completed_minor,
      coalesce(sum(participants) FILTER (WHERE status IN ('CONFIRMED', 'COMPLETED')), 0)::int AS people,
      coalesce(sum(units) FILTER (WHERE status IN ('CONFIRMED', 'COMPLETED')), 0)::int AS units,
      count(*) FILTER (WHERE status = 'PENDING')::int AS pending_count,
      count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_count,
      count(*) FILTER (WHERE status = 'NO_SHOW')::int AS no_show_count
    FROM booking
    WHERE ${scopeSql(scope)} AND starts_at >= ${start} AND starts_at < ${end}
    GROUP BY 1
    ORDER BY 1`);

  const labels = await labelsFor(
    q.groupBy,
    kind,
    rows.map((r) => r.key),
  );
  const toRow = (r: SqlRow): ReportRow => ({
    key: r.key,
    label: labels.get(r.key) ?? r.key,
    confirmedCount: r.confirmed_count,
    confirmedMinor: Number(r.confirmed_minor),
    completedCount: r.completed_count,
    completedMinor: Number(r.completed_minor),
    people: r.people,
    units: r.units,
    pendingCount: r.pending_count,
    cancelledCount: r.cancelled_count,
    noShowCount: r.no_show_count,
  });
  let result = rows.map(toRow);
  // Time series are complete (every day / month of the period), so charts show gaps as zero.
  if (q.groupBy === 'day' || q.groupBy === 'month') {
    const byKey = new Map(result.map((r) => [r.key, r]));
    result = periodKeys(q.from, q.to, q.groupBy).map((k) => byKey.get(k) ?? { key: k, label: k, ...emptyTotals() });
  } else {
    // Largest revenue first for rankings.
    result.sort((a, b) => b.confirmedMinor + b.completedMinor - (a.confirmedMinor + a.completedMinor));
  }
  const totals = emptyTotals();
  for (const r of result) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k];
  return {
    from: q.from,
    to: q.to,
    groupBy: q.groupBy,
    kind,
    ownOnly: scope.ownOnly,
    currency: 'TRY',
    rows: result,
    totals,
  };
}

function periodKeys(from: string, to: string, group: 'day' | 'month'): string[] {
  const keys: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = group === 'day' ? d : d.slice(0, 7);
    if (keys[keys.length - 1] !== k) keys.push(k);
  }
  return keys;
}

/** Display names for group keys; special keys keep their code (`direct`, `agency`) for the UI to translate. */
async function labelsFor(
  group: ReportGroup,
  kind: 'PROVIDER' | 'AGENCY',
  keys: string[],
): Promise<Map<string, string>> {
  const ids = keys.filter((k) => k !== DIRECT && k !== AGENCY_ENTRIES);
  switch (group) {
    case 'activity':
      return activityNames(ids);
    case 'party':
      return organizationNames(ids);
    case 'staff':
      return userNames(ids);
    default:
      return new Map();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Occupancy (providers, `report:read`)

export type SlotOccupancyRow = {
  key: string;
  label: string;
  sessions: number;
  /** Sessions with a participant capacity; only these count towards the rate. */
  cappedSessions: number;
  capacity: number;
  /** Seats taken by confirmed, completed and no-show bookings (a no-show still held the place). */
  booked: number;
  /** Seats taken in sessions with a capacity (the numerator of the rate). */
  bookedCapped: number;
  /** bookedCapped / capacity, 0..1; null without capacity. */
  rate: number | null;
};

export type PoolOccupancy = {
  poolId: string;
  name: string;
  kind: string;
  quantity: number;
  /** Days of the period with at least one resource in use. */
  usedDays: number;
  /** Highest number of resources in use at the same time, and its day. */
  peak: number;
  peakDay: string | null;
  /** Average of daily peak / quantity over used days, 0..1. */
  averagePeakRate: number | null;
  /** Σ resources × hours in use within the period. */
  resourceHours: number;
  days: { date: string; peak: number }[];
};

export type OccupancyReport = {
  from: string;
  to: string;
  groupBy: 'day' | 'activity';
  slots: SlotOccupancyRow[];
  slotTotals: Omit<SlotOccupancyRow, 'key' | 'label'>;
  pools: PoolOccupancy[];
};

const OCCUPYING = ['CONFIRMED', 'COMPLETED', 'NO_SHOW'] as const;

export async function occupancyReport(
  ctx: AuthenticatedContext,
  query: z.input<typeof occupancyReportSchema>,
): Promise<OccupancyReport> {
  const orgCtx = await authorize(ctx);
  requireKind(orgCtx, 'PROVIDER');
  if (!orgCtx.permissions.includes('report:read')) {
    throw new AppError('FORBIDDEN', 'You do not have permission to do this.', {
      extensions: { permission: 'report:read' },
    });
  }
  const q = occupancyReportSchema.parse(query);
  const { start, end } = period(q.from, q.to, OCCUPANCY_MAX_DAYS);
  const organizationId = orgCtx.organization.organizationId;

  // Time slots: sessions of the period (cancelled ones left out) with their taken seats.
  const [sessions, activities] = await Promise.all([
    db().activitySession.findMany({
      where: { organizationId, startsAt: { gte: start, lt: end }, status: { not: 'CANCELLED' } },
      select: { id: true, activityId: true, startsAt: true, capacityCap: true },
    }),
    listActivities(ctx),
  ]);
  const seats = await db().booking.groupBy({
    by: ['sessionId'],
    where: {
      organizationId,
      sessionId: { in: sessions.map((s) => s.id) },
      status: { in: [...OCCUPYING] },
    },
    _sum: { seats: true },
  });
  const seatsBySession = new Map(seats.map((s) => [s.sessionId, s._sum.seats ?? 0]));
  const activityById = new Map(activities.map((a) => [a.id, a]));
  const slotMap = new Map<string, SlotOccupancyRow>();
  const blankSlot = (key: string, label: string): SlotOccupancyRow => ({
    key,
    label,
    sessions: 0,
    cappedSessions: 0,
    capacity: 0,
    booked: 0,
    bookedCapped: 0,
    rate: null,
  });
  if (q.groupBy === 'day') for (const k of periodKeys(q.from, q.to, 'day')) slotMap.set(k, blankSlot(k, k));
  for (const s of sessions) {
    const key = q.groupBy === 'day' ? utcToWallTime(s.startsAt, TIME_ZONE).slice(0, 10) : s.activityId;
    const row = slotMap.get(key) ?? blankSlot(key, q.groupBy === 'day' ? key : (activityById.get(key)?.name ?? key));
    slotMap.set(key, row);
    const capacity = s.capacityCap ?? activityById.get(s.activityId)?.sessionCapacity ?? null;
    const booked = seatsBySession.get(s.id) ?? 0;
    row.sessions += 1;
    row.booked += booked;
    if (capacity !== null) {
      row.cappedSessions += 1;
      row.capacity += capacity;
      row.bookedCapped += booked;
    }
  }
  const slots = [...slotMap.values()].map((r) => ({ ...r, rate: rateOf(r) }));
  if (q.groupBy === 'activity') slots.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  const slotTotals = slots.reduce(
    (t, r) => ({
      sessions: t.sessions + r.sessions,
      cappedSessions: t.cappedSessions + r.cappedSessions,
      capacity: t.capacity + r.capacity,
      booked: t.booked + r.booked,
      bookedCapped: t.bookedCapped + r.bookedCapped,
      rate: null,
    }),
    { sessions: 0, cappedSessions: 0, capacity: 0, booked: 0, bookedCapped: 0, rate: null as number | null },
  );
  slotTotals.rate = rateOf(slotTotals);

  return {
    from: q.from,
    to: q.to,
    groupBy: q.groupBy,
    slots,
    slotTotals,
    pools: await poolOccupancy(organizationId, q, start, end),
  };
}

/** Rate over capped sessions only: seats of uncapped sessions have no capacity to compare with. */
function rateOf(r: { capacity: number; bookedCapped: number }): number | null {
  return r.capacity === 0 ? null : Math.min(1, r.bookedCapped / r.capacity);
}

async function poolOccupancy(
  organizationId: string,
  q: { from: string; to: string },
  start: Date,
  end: Date,
): Promise<PoolOccupancy[]> {
  // The booking's own, unreleased allocations (not those held for pending change requests).
  const allocations = await db().resourceAllocation.findMany({
    where: {
      organizationId,
      releasedAt: null,
      changeId: null,
      startsAt: { lt: end },
      endsAt: { gt: start },
      booking: { status: { in: [...OCCUPYING] } },
    },
    select: { poolId: true, quantity: true, startsAt: true, endsAt: true },
  });
  // Current pools, plus archived ones that were in use in the period: archiving must not erase past usage.
  const pools = await db().resourcePool.findMany({
    where: {
      organizationId,
      OR: [{ archivedAt: null }, { id: { in: [...new Set(allocations.map((a) => a.poolId))] } }],
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, kind: true, quantity: true },
  });
  const byPool = new Map<string, { at: number; delta: number }[]>();
  const hours = new Map<string, number>();
  for (const a of allocations) {
    const from = Math.max(a.startsAt.getTime(), start.getTime());
    const to = Math.min(a.endsAt.getTime(), end.getTime());
    if (to <= from) continue;
    const events = byPool.get(a.poolId) ?? [];
    events.push({ at: from, delta: a.quantity }, { at: to, delta: -a.quantity });
    byPool.set(a.poolId, events);
    hours.set(a.poolId, (hours.get(a.poolId) ?? 0) + (a.quantity * (to - from)) / 3_600_000);
  }
  const dayKeys = periodKeys(q.from, q.to, 'day');
  return pools.map((pool) => {
    const peaks = new Map<string, number>(dayKeys.map((d) => [d, 0]));
    const events = (byPool.get(pool.id) ?? []).sort((x, y) => x.at - y.at || x.delta - y.delta);
    let current = 0;
    for (let i = 0; i < events.length; i++) {
      current += events[i]!.delta;
      const next = events[i + 1];
      if (!next || current <= 0 || next.at <= events[i]!.at) continue;
      // The level `current` holds during [events[i].at, next.at): credit every day it touches.
      const firstDay = utcToWallTime(new Date(events[i]!.at), TIME_ZONE).slice(0, 10);
      const lastDay = utcToWallTime(new Date(next.at - 1), TIME_ZONE).slice(0, 10);
      for (let d = firstDay; d <= lastDay; d = addDays(d, 1)) {
        if (peaks.has(d) && peaks.get(d)! < current) peaks.set(d, current);
      }
    }
    const days = dayKeys.map((date) => ({ date, peak: peaks.get(date) ?? 0 }));
    const used = days.filter((d) => d.peak > 0);
    const top = used.reduce<{ date: string; peak: number } | null>((m, d) => (!m || d.peak > m.peak ? d : m), null);
    return {
      poolId: pool.id,
      name: pool.name,
      kind: pool.kind,
      quantity: pool.quantity,
      usedDays: used.length,
      peak: top?.peak ?? 0,
      peakDay: top?.date ?? null,
      averagePeakRate:
        used.length && pool.quantity > 0
          ? used.reduce((s, d) => s + Math.min(1, d.peak / pool.quantity), 0) / used.length
          : null,
      resourceHours: Math.round((hours.get(pool.id) ?? 0) * 10) / 10,
      days,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Booking list export (CSV is built by the delivery layer; the read is audited)

export type ExportRow = {
  reference: string;
  start: string;
  end: string;
  activityName: string;
  /** Agencies: the provider; providers: the agency, or null for their own bookings. */
  partyName: string | null;
  leadGuestName: string;
  participants: number;
  units: number;
  /** Null while an agency request waits for the provider's price (ADR-0014). */
  totalMinor: number | null;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  enteredBy: string | null;
  createdAt: string;
};

/** Every booking of a period, by activity day, for the CSV download (FR-RPT-04). Limited to 20 000 rows. */
export async function exportBookings(
  ctx: AuthenticatedContext,
  query: z.input<typeof bookingExportSchema>,
): Promise<{ kind: 'PROVIDER' | 'AGENCY'; rows: ExportRow[] }> {
  const scope = await reportScope(ctx);
  const q = bookingExportSchema.parse(query);
  const { start, end } = period(q.from, q.to, REPORT_MAX_DAYS);
  const { orgCtx, ownOnly } = scope;
  const isAgency = orgCtx.organization.kind === 'AGENCY';
  const where = {
    ...(isAgency
      ? { agencyOrganizationId: orgCtx.organization.organizationId }
      : { organizationId: orgCtx.organization.organizationId }),
    ...(ownOnly ? { createdByUserId: orgCtx.user.id } : {}),
    startsAt: { gte: start, lt: end },
  };
  const rows = await db().booking.findMany({
    where,
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: EXPORT_MAX_ROWS + 1,
    select: {
      reference: true,
      startsAt: true,
      endsAt: true,
      activityId: true,
      organizationId: true,
      agencyOrganizationId: true,
      leadGuestName: true,
      participants: true,
      units: true,
      totalMinor: true,
      status: true,
      createdByUserId: true,
      createdAt: true,
    },
  });
  if (rows.length > EXPORT_MAX_ROWS) {
    throw new AppError('VALIDATION_FAILED', 'Too many bookings for one file. Choose a shorter period.', {
      errors: [{ pointer: '/to', code: 'TOO_MANY_ROWS' }],
    });
  }
  const [activities, parties, users] = await Promise.all([
    activityNames(rows.map((r) => r.activityId)),
    organizationNames(
      rows.flatMap((r) => (isAgency ? [r.organizationId] : r.agencyOrganizationId ? [r.agencyOrganizationId] : [])),
    ),
    // Providers see who of their own staff entered a booking; agency entries are the agency's business.
    userNames(rows.flatMap((r) => (isAgency || !r.agencyOrganizationId ? [r.createdByUserId] : []))),
  ]);
  await inTransaction((tx) =>
    recordAudit(tx, {
      actor: { type: 'USER', userId: orgCtx.user.id },
      organizationId: orgCtx.organization.organizationId,
      action: 'report.bookings_exported',
      target: { type: 'booking', id: '*' },
      changes: { from: q.from, to: q.to, count: rows.length, ownOnly },
      requestId: orgCtx.requestId,
      ip: orgCtx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: orgCtx.headers.get('user-agent'),
    }),
  );
  const data = rows.map((r) => ({
    reference: r.reference,
    start: utcToWallTime(r.startsAt, TIME_ZONE),
    end: utcToWallTime(r.endsAt, TIME_ZONE),
    activityName: activities.get(r.activityId) ?? '',
    partyName: isAgency
      ? (parties.get(r.organizationId) ?? null)
      : r.agencyOrganizationId
        ? (parties.get(r.agencyOrganizationId) ?? null)
        : null,
    leadGuestName: r.leadGuestName,
    participants: r.participants,
    units: r.units,
    totalMinor: r.totalMinor,
    status: r.status,
    enteredBy: isAgency || !r.agencyOrganizationId ? (users.get(r.createdByUserId) ?? null) : null,
    createdAt: utcToWallTime(r.createdAt, TIME_ZONE),
  }));
  return { kind: orgCtx.organization.kind, rows: data };
}

// ---------------------------------------------------------------------------------------------------------------------
// Platform overview (FR-RPT-03): booking volume across tenants, counts and amounts only.

export type PlatformBookingVolume = {
  /** Bookings created in the last 30 days, by status now. */
  created30Days: number;
  confirmedOrCompleted30Days: number;
  /** Confirmed + completed amounts of bookings created in the last 30 days (minor units, TRY). */
  amount30DaysMinor: number;
  /** Providers with at least one booking created in the last 30 days. */
  activeProviders30Days: number;
};

export async function platformBookingVolume(ctx: AuthenticatedContext): Promise<PlatformBookingVolume> {
  requirePlatformAdmin(ctx);
  const since = new Date(Date.now() - 30 * 24 * 3_600_000);
  const [row] = await db().$queryRaw<
    { created: number; confirmed: number; amount: bigint; providers: number }[]
  >(Prisma.sql`
    SELECT count(*)::int AS created,
      count(*) FILTER (WHERE status IN ('CONFIRMED', 'COMPLETED'))::int AS confirmed,
      coalesce(sum(total_minor) FILTER (WHERE status IN ('CONFIRMED', 'COMPLETED')), 0)::bigint AS amount,
      count(DISTINCT organization_id)::int AS providers
    FROM booking WHERE created_at >= ${since}`);
  return {
    created30Days: row?.created ?? 0,
    confirmedOrCompleted30Days: row?.confirmed ?? 0,
    amount30DaysMinor: Number(row?.amount ?? 0),
    activeProviders30Days: row?.providers ?? 0,
  };
}
