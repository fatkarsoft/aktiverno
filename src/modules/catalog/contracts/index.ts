/** Public API of the catalog module (ARCHITECTURE.md §3). */
export {
  activityReadiness,
  catalogSettingsSchema,
  createActivity,
  createActivitySchema,
  getActivity,
  getCatalogSettings,
  listActivities,
  lockActivity,
  participantCategoriesSchema,
  replaceParticipantCategories,
  setActivityStatusInTx,
  statusSchema,
  updateActivity,
  updateActivitySchema,
  updateCatalogSettings,
} from '../application/activities';
export type {
  ActivityView,
  CatalogSettingsView,
  LocalizedTextView,
  ParticipantCategoryView,
} from '../application/activities';
export type { BookingMode, BookingUnit, OpeningHours, ReadinessIssue, RequirementMode } from '../domain/activity';
