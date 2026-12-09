/** Response view types only (no runtime code), safe to import from client components. */
export type { PoolView, UnavailabilityView, UnitView } from '../application/resources';
export type { ActivityDetail, RequirementView } from '../application/activity-setup';
export type { ScheduleView, SessionView } from '../application/sessions';
export type { RentalAvailability, SessionAvailability, SlotAvailability } from '../application/availability';
export type { BookingPage, BookingView, PendingChangeView, Quote, QuoteLine } from '../application/bookings';
export type { BookingHistoryEntry } from '../application/booking-lifecycle';
export type { OfferView } from '../application/agency-catalog';
export type {
  AgencyDashboard,
  Attention,
  BookingParty,
  Dashboard,
  DayCount,
  ProviderDashboard,
  SessionToday,
} from '../application/dashboard';
export type {
  BookingReport,
  ExportRow,
  OccupancyReport,
  PoolOccupancy,
  ReportGroup,
  ReportRow,
  SlotOccupancyRow,
} from '../application/reports';
