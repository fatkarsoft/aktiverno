'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { SupportAccessView } from '@/modules/organizations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';

const MINUTES = [30, 60, 120] as const;

/**
 * Support access of the calling admin to one organization (Q-13, SPR-011-T003): open it with a reason and a time
 * limit, then read the organization's bookings; end it early. The organization's owners see every access.
 */
export function SupportPanel({
  organizationId,
  mine,
  history,
}: {
  organizationId: string;
  mine: SupportAccessView | null;
  history: ReactNode;
}) {
  const t = useTranslations('support');
  const format = useFormatter();
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState<(typeof MINUTES)[number]>(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/v1/admin/organizations/${organizationId}/support-access`;

  const start = async () => {
    if (reason.trim().length < 10) return setError(t('reasonTooShort'));
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(url, { method: 'POST', body: { reason: reason.trim(), minutes } });
      if (!result.ok) return setError(t('errors.generic'));
      setReason('');
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  const end = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(url, { method: 'DELETE' });
      if (!result.ok) return setError(t('errors.generic'));
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-md font-semibold text-primary">{t('title')}</h2>
        <p className="text-sm text-tertiary">{t('hint')}</p>
      </div>
      {error && <FormAlert>{error}</FormAlert>}
      {mine ? (
        <div className="flex flex-col gap-3 rounded-lg border border-secondary bg-warning-primary p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-semibold text-primary">
              {t('openUntil', { time: format.dateTime(new Date(mine.expiresAt), { timeStyle: 'short' }) })}
            </span>
            <span className="truncate text-sm text-secondary">{mine.reason}</span>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button size="sm" color="primary" href={`/admin/organizations/${organizationId}/support`}>
              {t('viewBookings')}
            </Button>
            <Button size="sm" color="secondary" isLoading={busy} onPress={() => void end()}>
              {t('end')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <Input
            className="flex-1"
            label={t('reason')}
            placeholder={t('reasonPlaceholder')}
            value={reason}
            onChange={setReason}
            maxLength={500}
          />
          <NativeSelect
            className="w-full lg:w-40"
            label={t('duration')}
            value={String(minutes)}
            onChange={(e) => setMinutes(Number(e.target.value) as (typeof MINUTES)[number])}
            options={MINUTES.map((m) => ({ value: String(m), label: t('minutes', { count: m }) }))}
          />
          <Button size="md" color="secondary" isLoading={busy} onPress={() => void start()}>
            {t('start')}
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-3 border-t border-secondary pt-4">
        <h3 className="text-sm font-semibold text-secondary">{t('recent')}</h3>
        {history}
      </div>
    </section>
  );
}
