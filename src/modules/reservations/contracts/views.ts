/** Response view types only (no runtime code), safe to import from client components. */
export type { PoolView, UnavailabilityView, UnitView } from '../application/resources';
export type { ActivityDetail, ActivityPoolView } from '../application/activity-setup';
export type { SlotAvailability } from '../application/availability';
export type { BookingPage, BookingView, PendingChangeView, Quote } from '../application/bookings';
export type { BookingHistoryEntry } from '../application/booking-lifecycle';
export type { OfferView } from '../application/agency-catalog';
export type {
  AgencyDashboard,
  Attention,
  BookingParty,
  Dashboard,
  DayCount,
  ProviderDashboard,
} from '../application/dashboard';
export type {
  BookingReport,
  ExportRow,
  OccupancyReport,
  PoolOccupancy,
  ReportGroup,
  ReportRow,
} from '../application/reports';
