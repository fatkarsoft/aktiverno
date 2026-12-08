'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Problem } from '@/features/organizations/api-client';

type Namespace = 'resources.errors' | 'activities.errors' | 'activities.sessions.errors';

/**
 * Runs an /api/v1 action: pending state, translated error (problem `reason` when the namespace has a message for it,
 * else validation/forbidden/generic), page refresh on success and on 412 (another tab switched organizations).
 */
export function useApiAction(namespace: Namespace, reasons: readonly string[]) {
  const t = useTranslations();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = (key: string) => t(`${namespace}.${key}` as Parameters<typeof t>[0]);

  const messageFor = (problem: Problem) => {
    const reason = (problem as { reason?: string }).reason;
    if (reason && reasons.includes(reason)) return message(reason);
    if (problem.status === 422) return message('validation');
    if (problem.status === 403) return message('forbidden');
    return message('generic');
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
      setError(message('generic'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run, clearError: () => setError(null) };
}
