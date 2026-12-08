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
