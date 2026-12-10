/** Public API of the reservations module (ARCHITECTURE.md §3): resources, activity pools, availability, bookings. */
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
  activityPoolSchema,
  changeActivityStatus,
  editActivity,
  getActivityDetail,
  setActivityPool,
} from '../application/activity-setup';
export type { ActivityDetail, ActivityPoolView } from '../application/activity-setup';
export { addDays, BOOKING_HORIZON_DAYS, isDate, isoWeekday } from '../domain/calendar';
export { agencySlotAvailability, slotAvailability, slotDaySchema } from '../application/availability';
export type { SlotAvailability } from '../application/availability';
export {
  agencyBookingSchema,
  bookingListSchema,
  cancelBooking,
  cancelBookingSchema,
  confirmBooking,
  priceSchema,
  rejectionSchema,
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
} from '../application/reports';
