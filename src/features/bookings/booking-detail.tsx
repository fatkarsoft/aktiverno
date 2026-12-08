'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { formatLira } from '@/features/shared/money';
import type { BookingView } from '@/modules/reservations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { BookingStatusBadge } from './status-badge';

/** One booking: what, when, who, price snapshot; cancellation with a reason (SPR-006). */
export function BookingDetail({
  organizationId,
  booking: b,
  canCancel,
}: {
  organizationId: string;
  booking: BookingView;
  canCancel: boolean;
}) {
  const t = useTranslations('bookings');
  const router = useRouter();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancellable =
    (b.status === 'CONFIRMED' || b.status === 'PENDING') && new Date(`${b.end}:00+03:00`) > new Date();

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(`/api/v1/bookings/${b.id}/cancel`, {
        method: 'POST',
        body: { reason: reason.trim() },
        headers: { 'x-organization-id': organizationId },
      });
      if (!result.ok)
        return setError(result.problem.status === 422 ? t('detail.reasonRequired') : t('form.errors.generic'));
      setCancelling(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string | null][] = [
    [t('detail.when'), `${b.start.slice(0, 10)} ${b.start.slice(11)}–${b.end.slice(11)}`],
    [t('detail.activity'), b.activityName],
    [t('detail.guest'), b.leadGuestName],
    [t('detail.phone'), b.leadGuestPhone],
    [t('detail.pickup'), b.pickupInfo],
    [t('detail.notes'), b.notes],
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-display-xs font-semibold text-primary">{b.reference}</h1>
        <BookingStatusBadge status={b.status} />
      </div>
      {b.status === 'CANCELLED' && (
        <FormAlert tone="info">{t('detail.cancelledBecause', { reason: b.cancelReason ?? '—' })}</FormAlert>
      )}
      <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-1">
              <dt className="text-sm text-tertiary">{label}</dt>
              <dd className="text-sm font-medium text-primary">{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="flex flex-col gap-2 rounded-xl border border-secondary bg-primary p-4 text-sm shadow-xs md:p-6">
        <h2 className="text-md font-semibold text-primary">{t('detail.price')}</h2>
        {b.lines.map((l) => (
          <div key={l.categoryCode ?? 'unit'} className="flex justify-between gap-4 text-secondary">
            <span>
              {l.quantity} × {l.categoryName ?? t('form.perUnit')} ({formatLira(l.unitPriceMinor)} TL)
            </span>
            <span className="tabular-nums">{formatLira(l.quantity * l.unitPriceMinor)} TL</span>
          </div>
        ))}
        {b.priceOverridden && (
          <div className="flex justify-between gap-4 text-tertiary">
            <span>{t('detail.listTotal')}</span>
            <span className="tabular-nums line-through">{formatLira(b.listTotalMinor)} TL</span>
          </div>
        )}
        <div className="flex justify-between gap-4 border-t border-secondary pt-2 font-semibold text-primary">
          <span>{b.priceOverridden ? t('detail.manualTotal') : t('form.total')}</span>
          <span className="tabular-nums">{formatLira(b.totalMinor)} TL</span>
        </div>
      </section>
      {canCancel && cancellable && (
        <section className="flex flex-col gap-3">
          {error && <FormAlert>{error}</FormAlert>}
          {cancelling ? (
            <div className="flex flex-col gap-3 rounded-xl border border-error_subtle bg-primary p-4 sm:flex-row sm:items-end">
              <Input
                className="flex-1"
                label={t('detail.reason')}
                value={reason}
                onChange={setReason}
                maxLength={500}
              />
              <div className="flex gap-2">
                <Button size="md" color="secondary" onPress={() => setCancelling(false)}>
                  {t('form.cancel')}
                </Button>
                <Button size="md" color="primary-destructive" isLoading={busy} onPress={() => void cancel()}>
                  {t('detail.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <Button size="md" color="secondary-destructive" onPress={() => setCancelling(true)}>
                {t('detail.cancel')}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
