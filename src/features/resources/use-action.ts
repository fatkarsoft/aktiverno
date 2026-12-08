'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Problem } from '@/features/organizations/api-client';

const REASONS = [
  'DUPLICATE_NAME',
  'DUPLICATE_CODE',
  'CAPACITY_CONFLICT',
  'UNIT_ALREADY_UNAVAILABLE',
  'UNIT_HAS_UNAVAILABILITY',
  'QUANTITY_FROM_UNITS',
] as const;

/** Runs a resource API action: pending state, translated error, page refresh on success. */
export function useResourceAction() {
  const t = useTranslations('resources.errors');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageFor = (problem: Problem) => {
    const reason = (problem as { reason?: string }).reason;
    if (reason && (REASONS as readonly string[]).includes(reason)) return t(reason as (typeof REASONS)[number]);
    if (problem.status === 422) return t('validation');
    if (problem.status === 403) return t('forbidden');
    return t('generic');
  };

  async function run<T>(
    action: () => Promise<{ ok: true; data: T } | { ok: false; problem: Problem }>,
  ): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) {
        if (result.problem.status === 412) router.refresh();
        setError(messageFor(result.problem));
        return null;
      }
      router.refresh();
      return result.data;
    } catch {
      setError(t('generic'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(null) };
}
