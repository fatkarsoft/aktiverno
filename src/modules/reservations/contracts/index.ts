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
export { addDays, isDate, SESSION_HORIZON_DAYS } from '../domain/schedule';
export {
  availabilityRangeSchema,
  rentalAvailability,
  rentalQuerySchema,
  sessionAvailability,
} from '../application/availability';
export type { RentalAvailability, SessionAvailability } from '../application/availability';
export {
  bookingListSchema,
  cancelBooking,
  cancelBookingSchema,
  createBookingSchema,
  createDirectBooking,
  getBooking,
  listBookings,
  quoteBooking,
  quoteSchema,
} from '../application/bookings';
export type { BookingView, Quote } from '../application/bookings';
