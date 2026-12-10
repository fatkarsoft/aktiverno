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
  setActivityStatusInTx,
  statusSchema,
  updateActivity,
  updateActivitySchema,
  updateCatalogSettings,
} from '../application/activities';
export type { ActivityView, CatalogSettingsView } from '../application/activities';
export { MAX_DURATION_MINUTES } from '../domain/activity';
export type { OpeningHours, ReadinessIssue } from '../domain/activity';
