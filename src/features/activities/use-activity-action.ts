'use client';

import { useApiAction } from '@/features/shared/use-api-action';

const REASONS = ['NOT_READY', 'POOL_IN_USE', 'POOL_ARCHIVED'] as const;

export const useActivityAction = () => useApiAction('activities.errors', REASONS);
