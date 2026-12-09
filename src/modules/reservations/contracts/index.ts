/** Public API of the reservations module (ARCHITECTURE.md §3). Resources in S4; sessions and bookings follow. */
export {
  createPool,
  createPoolSchema,
  createUnavailability,
  createUnavailabilitySchema,
  createUnit,
  createUnitSchema,
  deleteUnavailability,
  getPool,
  listPools,
  listUnavailability,
  listUnits,
  updatePool,
  updatePoolSchema,
  updateUnit,
  updateUnitSchema,
} from '../application/resources';
export type { PoolView, UnavailabilityView, UnitView } from '../application/resources';
export {
  changeActivityStatus,
  editActivity,
  editParticipantCategories,
  getActivityDetail,
  listRequirements,
  replaceRequirements,
  requirementsSchema,
} from '../application/activity-setup';
export type { ActivityDetail, RequirementView } from '../application/activity-setup';
export {
  createSchedule,
  createSession,
  createSessionSchema,
  deleteSchedule,
  listSchedules,
  listSessions,
  rollSessionsForward,
  scheduleSchema,
  sessionRangeSchema,
  updateSchedule,
  updateSession,
  updateSessionSchema,
} from '../application/sessions';
export type { ScheduleView, SessionView } from '../application/sessions';
export { addDays, isDate, isoWeekday, SESSION_HORIZON_DAYS } from '../domain/schedule';
export {
  agencyRentalAvailability,
  agencySessionAvailability,
  agencySlotAvailability,
  availabilityRangeSchema,
  rentalAvailability,
  rentalQuerySchema,
  sessionAvailability,
  slotAvailability,
  slotDaySchema,
} from '../application/availability';
export type { RentalAvailability, SessionAvailability, SlotAvailability } from '../application/availability';
export {
  agencyBookingSchema,
  bookingListSchema,
  cancelBooking,
  cancelBookingSchema,
  confirmBooking,
  priceSchema,
  countPendingBookings,
  createAgencyBooking,
  createBookingSchema,
  createDirectBooking,
  expireHeldBookings,
  getBooking,
  listBookings,
  quoteAgencyBooking,
  quoteBooking,
  quoteSchema,
  rejectBooking,
} from '../application/bookings';
export type { BookingPage, BookingView, PendingChangeView, Quote } from '../application/bookings';
export {
  approveBookingChange,
  changeSlotSchema,
  getBookingHistory,
  markBookingOutcome,
  modifyBooking,
  modifyBookingSchema,
  quoteBookingChange,
  rejectBookingChange,
  withdrawBookingChange,
} from '../application/booking-lifecycle';
export type { BookingHistoryEntry } from '../application/booking-lifecycle';
export { getProviderOffer, listProviderOffers } from '../application/agency-catalog';
export type { OfferView } from '../application/agency-catalog';
export { bookingOutboxHandlers } from '../application/booking-notifications';
export {
  bookingSearchSchema,
  getAttention,
  getDashboard,
  listBookingParties,
  searchBookings,
} from '../application/dashboard';
export type {
  AgencyDashboard,
  Attention,
  BookingParty,
  Dashboard,
  DayCount,
  ProviderDashboard,
  SessionToday,
} from '../application/dashboard';
export { supportGetBooking, supportListBookings } from '../application/support';
export {
  bookingExportSchema,
  bookingReport,
  bookingReportSchema,
  exportBookings,
  occupancyReport,
  occupancyReportSchema,
  platformBookingVolume,
  OCCUPANCY_MAX_DAYS,
  REPORT_GROUPS,
  REPORT_MAX_DAYS,
  type BookingReport,
  type ExportRow,
  type OccupancyReport,
  type PoolOccupancy,
  type ReportGroup,
  type ReportRow,
  type SlotOccupancyRow,
} from '../application/reports';
