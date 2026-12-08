'use client';

import { useApiAction } from '@/features/shared/use-api-action';

const REASONS = [
  'POOL_IN_USE',
  'DUPLICATE_NAME',
  'DUPLICATE_CODE',
  'CAPACITY_CONFLICT',
  'UNIT_ALREADY_UNAVAILABLE',
  'UNIT_HAS_UNAVAILABILITY',
  'QUANTITY_FROM_UNITS',
] as const;

/** Resource page actions with messages from `resources.errors`. */
export const useResourceAction = () => useApiAction('resources.errors', REASONS);
