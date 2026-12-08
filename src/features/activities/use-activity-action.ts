'use client';

import { useApiAction } from '@/features/shared/use-api-action';

const REASONS = ['NOT_READY', 'STRUCTURE_LOCKED', 'CATEGORIES_NOT_USED', 'POOL_IN_USE'] as const;

export const useActivityAction = () => useApiAction('activities.errors', REASONS);
