'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { formatLira } from '@/features/shared/money';
import type { BookingHistoryEntry, BookingView } from '@/modules/reservations/contracts/views';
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
  canEdit,
  canComplete,
  history,
}: {
  organizationId: string;
  booking: BookingView;
  isAgency: boolean;
  canCancel: boolean;
  canConfirm: boolean;
  canEdit: boolean;
  canComplete: boolean;
  history: BookingHistoryEntry[];
}) {
  const t = useTranslations('bookings');
  const router = useRouter();
  const [cancelling, setCancelling] = useState<'cancel' | 'reject' | 'change/reject' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actionLabel = (action: string) => {
    const key = `detail.actions.${action.replace(/^booking\./, '')}` as 'detail.actions.other';
    return t.has(key) ? t(key) : t('detail.actions.other');
  };
  const now = new Date();
  const open = b.status === 'CONFIRMED' || b.status === 'PENDING';
  const cancellable = open && new Date(`${b.end}:00+03:00`) > now;
  const started = new Date(`${b.start}:00+03:00`) <= now;
  const change = b.pendingChange;

  const KNOWN = [
    'HOLD_EXPIRED',
    'CANCELLATION_CUTOFF_PASSED',
    'NOT_PENDING',
    'BOOKING_ENDED',
    'NO_PENDING_CHANGE',
    'NOT_STARTED',
    'NOT_CONFIRMED',
  ] as const;
  type Action =
    'cancel' | 'reject' | 'confirm' | 'complete' | 'no-show' | 'change/approve' | 'change/reject' | 'change/withdraw';
  const needsReason = (action: Action) => action === 'cancel' || action === 'reject' || action === 'change/reject';
  const act = async (action: Action) => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(`/api/v1/bookings/${b.id}/${action}`, {
        method: 'POST',
        body: needsReason(action) ? { reason: reason.trim() } : {},
        headers: { 'x-organization-id': organizationId },
      });
      if (!result.ok) {
        const code = (result.problem as { reason?: string }).reason;
        if (code && (KNOWN as readonly string[]).includes(code))
          setError(t(`detail.errors.${code}` as 'detail.errors.HOLD_EXPIRED'));
        else if (result.problem.status === 422)
          setError(action === 'cancel' ? t('detail.reasonRequired') : t('detail.reasonRequiredReject'));
        else setError(t('form.errors.generic'));
        if (code === 'HOLD_EXPIRED' || code === 'NOT_PENDING' || code === 'NO_PENDING_CHANGE') router.refresh();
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
      {/* Wide screens: booking on the left, open change request and history on the right (owner request 2026-12-09). */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] 2xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="flex min-w-0 flex-col gap-6">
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
                label={cancelling === 'cancel' ? t('detail.reason') : t('detail.rejectReason')}
                value={reason}
                onChange={setReason}
                maxLength={500}
              />
              <div className="flex gap-2">
                <Button size="md" color="secondary" onPress={() => setCancelling(null)}>
                  {t('form.cancel')}
                </Button>
                <Button size="md" color="primary-destructive" isLoading={busy} onPress={() => void act(cancelling)}>
                  {cancelling === 'cancel'
                    ? t('detail.cancel')
                    : cancelling === 'reject'
                      ? t('detail.reject')
                      : t('detail.rejectChange')}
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
              {canEdit && open && !started && (
                <Button size="md" color="secondary" href={`/bookings/${b.id}/edit`}>
                  {t('detail.edit')}
                </Button>
              )}
              {canComplete && b.status === 'CONFIRMED' && started && (
                <>
                  <Button size="md" isLoading={busy} onPress={() => void act('complete')}>
                    {t('detail.complete')}
                  </Button>
                  <Button size="md" color="secondary" isLoading={busy} onPress={() => void act('no-show')}>
                    {t('detail.noShow')}
                  </Button>
                </>
              )}
              {canCancel && cancellable && (isAgency || b.status === 'CONFIRMED') && (
                <Button size="md" color="secondary-destructive" onPress={() => setCancelling('cancel')}>
                  {t('detail.cancel')}
                </Button>
              )}
            </section>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-24">
          {change && (
            <section className="flex flex-col gap-3 rounded-xl border border-brand bg-primary p-4 text-sm shadow-xs md:p-6">
              <h2 className="text-md font-semibold text-primary">{t('detail.changeTitle')}</h2>
              <p className="text-secondary">
                {t(isAgency ? 'detail.changeAgency' : 'detail.changeProvider', {
                  until: `${change.holdExpiresAt.slice(0, 10)} ${change.holdExpiresAt.slice(11)}`,
                })}
              </p>
              <p className="font-medium text-primary">
                {t('detail.changeNew', {
                  when: `${change.start.slice(0, 10)} ${change.start.slice(11)}–${change.end.slice(11)}`,
                })}
                {' · '}
                {change.units > 0 ? t('units', { count: change.units }) : t('people', { count: change.participants })}
                {' · '}
                {t('detail.changeTotal', { total: formatLira(change.listTotalMinor) })}
              </p>
              {!cancelling && (
                <div className="flex flex-wrap gap-3">
                  {canConfirm && (
                    <Button size="md" isLoading={busy} onPress={() => void act('change/approve')}>
                      {t('detail.approveChange')}
                    </Button>
                  )}
                  {canConfirm && canCancel && (
                    <Button size="md" color="secondary-destructive" onPress={() => setCancelling('change/reject')}>
                      {t('detail.rejectChange')}
                    </Button>
                  )}
                  {isAgency && canEdit && (
                    <Button size="md" color="secondary" isLoading={busy} onPress={() => void act('change/withdraw')}>
                      {t('detail.withdrawChange')}
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}
          {history.length > 0 && (
            <section className="flex flex-col gap-3 rounded-xl border border-secondary bg-primary p-4 text-sm shadow-xs md:p-6">
              <h2 className="text-md font-semibold text-primary">{t('detail.history')}</h2>
              <ol className="flex flex-col gap-2">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-tertiary tabular-nums">
                      {h.at.slice(0, 10)} {h.at.slice(11)}
                    </span>
                    <span className="font-medium text-primary">{actionLabel(h.action)}</span>
                    <span className="text-tertiary">{h.system ? t('detail.system') : (h.actor ?? '')}</span>
                    {typeof h.details.reason === 'string' && (
                      <span className="text-secondary">— {h.details.reason}</span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
