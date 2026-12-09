/** Public API of the catalog module (ARCHITECTURE.md §3). */
export {
  activityNames,
  activityReadiness,
  catalogSettingsSchema,
  createActivity,
  createActivitySchema,
  getActivity,
  getCatalogSettings,
  getSellableActivity,
  listActivities,
  listSellableActivities,
  lockActivity,
  readActivityForBooking,
  participantCategoriesSchema,
  replaceParticipantCategories,
  setActivityStatusInTx,
  statusSchema,
  updateActivity,
  updateActivitySchema,
  updateCatalogSettings,
} from '../application/activities';
export type {
  ActivityTimingChange,
  ActivityView,
  CatalogSettingsView,
  ParticipantCategoryView,
} from '../application/activities';
export type { BookingMode, BookingUnit, OpeningHours, ReadinessIssue, RequirementMode } from '../domain/activity';
