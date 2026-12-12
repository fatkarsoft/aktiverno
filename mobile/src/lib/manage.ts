import { useCallback } from 'react';
import { api, type ApiResult } from './api';
import type { OpeningRange } from './manage-format';
import { useBookingRead } from './use-booking-read';

/**
 * Response shapes of the management endpoints the app uses (SPR-015-T011/T012). They mirror the server's views
 * (catalog `ActivityView`, reservations `ActivityDetail` / `PoolView` / `UnitView` / `UnavailabilityView` /
 * `BookingReport` / `OccupancyReport`, organizations `MemberView`) until those responses get OpenAPI schemas.
 */
export type { OpeningRange };
export type ActivityView = {
  id: string;
  type: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  openingHours: OpeningRange[];
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
};
export type ActivityDetail = {
  activity: ActivityView;
  pool: { poolId: string; poolName: string; quantity: number; archived: boolean } | null;
  readiness: ('NAME_MISSING' | 'OPENING_HOURS_MISSING' | 'POOL_MISSING')[];
};
export type PoolView = {
  id: string;
  name: string;
  kind: string;
  quantity: number;
  tracksUnits: boolean;
  archived: boolean;
  activeUnits: number;
  upcomingUnavailability: number;
};
export type UnitView = { id: string; code: string; name: string | null; status: 'ACTIVE' | 'RETIRED' };
export type UnavailabilityView = {
  id: string;
  poolId: string;
  unitId: string | null;
  unitCode: string | null;
  quantity: number;
  startsAt: string;
  endsAt: string;
  reason: 'MAINTENANCE' | 'BREAKDOWN' | 'OTHER';
  note: string | null;
};
export type ReportTotals = {
  confirmedCount: number;
  confirmedMinor: number;
  completedCount: number;
  completedMinor: number;
  people: number;
  units: number;
  pendingCount: number;
  cancelledCount: number;
  noShowCount: number;
};
export type ReportGroup = 'day' | 'month' | 'activity' | 'party' | 'staff';
export type BookingReport = {
  from: string;
  to: string;
  groupBy: ReportGroup;
  kind: 'PROVIDER' | 'AGENCY';
  ownOnly: boolean;
  currency: string;
  rows: (ReportTotals & { key: string; label: string })[];
  totals: ReportTotals;
};
export type OccupancyReport = {
  from: string;
  to: string;
  pools: {
    poolId: string;
    name: string;
    kind: string;
    quantity: number;
    usedDays: number;
    peak: number;
    peakDay: string | null;
    averagePeakRate: number | null;
    resourceHours: number;
  }[];
};
export type Role = 'owner' | 'manager' | 'reservationStaff' | 'salesStaff' | 'operationsStaff';
export type MemberView = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role | null;
  joinedAt: string;
  isYou: boolean;
  passwordSet: boolean;
};
export type OrganizationView = {
  id: string;
  name: string;
  slug: string;
  legalName: string;
  kind: 'PROVIDER' | 'AGENCY';
  status: 'ACTIVE' | 'SUSPENDED';
  taxNumber: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
};
export type BookingSettings = {
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  cancellationPolicy: string | null;
};

/** GET a management resource and keep it fresh like the booking screens (focus, foreground, pull). */
export function useRead<T>(path: string | null) {
  const load = useCallback(
    (signal: AbortSignal): Promise<ApiResult<T>> =>
      path ? api<T>(path, { signal }) : Promise.resolve({ ok: false, problem: { status: 0 } }),
    [path],
  );
  return useBookingRead(load);
}
