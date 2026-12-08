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

/**
 * One booking: what, when, who, price snapshot; cancellation with a reason (SPR-006). Agency requests (SPR-007): the
 * provider confirms or rejects while the hold runs; the agency sees the deadline and may cancel its own booking.
 */
export function BookingDetail({
  organizationId,
  booking: b,
  isAgency,
  canCancel,
  canConfirm,
}: {
  organizationId: string;
  booking: BookingView;
  isAgency: boolean;
  canCancel: boolean;
  canConfirm: boolean;
}) {
  const t = useTranslations('bookings');
  const router = useRouter();
  const [cancelling, setCancelling] = useState<'cancel' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancellable =
    (b.status === 'CONFIRMED' || b.status === 'PENDING') && new Date(`${b.end}:00+03:00`) > new Date();

  const KNOWN = ['HOLD_EXPIRED', 'CANCELLATION_CUTOFF_PASSED', 'NOT_PENDING', 'BOOKING_ENDED'] as const;
  const act = async (action: 'cancel' | 'reject' | 'confirm') => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(`/api/v1/bookings/${b.id}/${action}`, {
        method: 'POST',
        body: action === 'confirm' ? {} : { reason: reason.trim() },
        headers: { 'x-organization-id': organizationId },
      });
      if (!result.ok) {
        const code = (result.problem as { reason?: string }).reason;
        if (code && (KNOWN as readonly string[]).includes(code))
          setError(t(`detail.errors.${code}` as 'detail.errors.HOLD_EXPIRED'));
        else if (result.problem.status === 422)
          setError(action === 'reject' ? t('detail.reasonRequiredReject') : t('detail.reasonRequired'));
        else setError(t('form.errors.generic'));
        if (code === 'HOLD_EXPIRED' || code === 'NOT_PENDING') router.refresh();
        return;
      }
      setCancelling(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string | null][] = [
    [t('detail.when'), `${b.start.slice(0, 10)} ${b.start.slice(11)}–${b.end.slice(11)}`],
    [t('detail.activity'), b.activityName],
    isAgency ? [t('detail.provider'), b.providerName] : [t('detail.agency'), b.agencyName ?? t('direct')],
    ...(b.agencyId ? ([[t('detail.agencyReference'), b.agencyReference]] as [string, string | null][]) : []),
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
      {b.status === 'PENDING' && b.holdExpiresAt && (
        <FormAlert tone="info">
          {t(isAgency ? 'detail.holdUntil' : 'detail.providerHoldUntil', {
            until: `${b.holdExpiresAt.slice(0, 10)} ${b.holdExpiresAt.slice(11)}`,
          })}
        </FormAlert>
      )}
      {b.status === 'CANCELLED' && (
        <FormAlert tone="info">
          {b.cancelSource ? `${t(`detail.cancelSource.${b.cancelSource}`)}. ` : ''}
          {b.cancelReason ? t('detail.cancelledBecause', { reason: b.cancelReason }) : ''}
        </FormAlert>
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
      {error && <FormAlert>{error}</FormAlert>}
      {cancelling ? (
        <section className="flex flex-col gap-3 rounded-xl border border-error_subtle bg-primary p-4 sm:flex-row sm:items-end">
          <Input
            className="flex-1"
            label={cancelling === 'reject' ? t('detail.rejectReason') : t('detail.reason')}
            value={reason}
            onChange={setReason}
            maxLength={500}
          />
          <div className="flex gap-2">
            <Button size="md" color="secondary" onPress={() => setCancelling(null)}>
              {t('form.cancel')}
            </Button>
            <Button size="md" color="primary-destructive" isLoading={busy} onPress={() => void act(cancelling)}>
              {cancelling === 'reject' ? t('detail.reject') : t('detail.cancel')}
            </Button>
          </div>
        </section>
      ) : (
        <section className="flex flex-wrap gap-3">
          {canConfirm && b.status === 'PENDING' && (
            <Button size="md" isLoading={busy} onPress={() => void act('confirm')}>
              {t('detail.confirm')}
            </Button>
          )}
          {canCancel && !isAgency && b.status === 'PENDING' && (
            <Button size="md" color="secondary-destructive" onPress={() => setCancelling('reject')}>
              {t('detail.reject')}
            </Button>
          )}
          {canCancel && cancellable && (isAgency || b.status === 'CONFIRMED') && (
            <Button size="md" color="secondary-destructive" onPress={() => setCancelling('cancel')}>
              {t('detail.cancel')}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
