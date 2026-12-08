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
  ActivityTimingChange,
  ActivityView,
  CatalogSettingsView,
  ParticipantCategoryView,
} from '../application/activities';
export type { BookingMode, BookingUnit, OpeningHours, ReadinessIssue, RequirementMode } from '../domain/activity';
export { getPrices, priceOn, pricesSchema, replacePrices } from '../application/prices';
export type { PriceTableView } from '../application/prices';
export type { PriceRow } from '../domain/pricing';
