'use client';

import { useTranslations } from 'next-intl';
import { transferMessage, whatsAppShareLink } from '@/shared/transfer-message';
import { WhatsAppIcon } from '@/ui/components/foundations/brand/whatsapp-icon';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { formatLira, parseLira } from '@/features/shared/money';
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
  // Confirming a request or approving a change asks for the provider's price first (ADR-0014).
  const [pricing, setPricing] = useState<'confirm' | 'change/approve' | null>(null);
  const approving = pricing === 'change/approve' ? change : null;
  const converting = !!approving && b.units === 0 && approving.units > 0;
  // The provider's price definition for this agency and activity (FR-PRC-05): only a starting value when confirming.
  const suggested = pricing === 'confirm' ? b.suggestedUnitPriceMinor : null;
  const act = async (action: Action, price?: { unitPriceMinor: number | null; totalMinor: number | null }) => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest(`/api/v1/bookings/${b.id}/${action}`, {
        method: 'POST',
        body: needsReason(action) ? { reason: reason.trim() } : (price ?? {}),
        headers: { 'x-organization-id': organizationId },
      });
      if (!result.ok) {
        const code = (result.problem as { reason?: string }).reason;
        if (code && (KNOWN as readonly string[]).includes(code))
          setError(t(`detail.errors.${code}` as 'detail.errors.HOLD_EXPIRED'));
        else if (code === 'PRICE_REQUIRED') setError(t('form.errors.priceRequired'));
        else if (code === 'TOTAL_TOO_LARGE') setError(t('form.errors.TOTAL_TOO_LARGE'));
        else if (result.problem.status === 422)
          setError(action === 'cancel' ? t('detail.reasonRequired') : t('detail.reasonRequiredReject'));
        else setError(t('form.errors.generic'));
        if (code === 'HOLD_EXPIRED' || code === 'NOT_PENDING' || code === 'NO_PENDING_CHANGE') router.refresh();
        return;
      }
      setCancelling(null);
      setPricing(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  // Transfer bookings: send the customer details to the driver or transfer company over WhatsApp (owner request
  // 2026-12-20; providers only, 2026-12-21). A wa.me link without a number: the sender picks the recipient and sends
  // from their own WhatsApp.
  const whatsApp =
    b.hasTransfer && open && !isAgency
      ? whatsAppShareLink(
          transferMessage(b, {
            title: t('detail.whatsapp.title'),
            number: t('detail.whatsapp.number'),
            activity: t('detail.whatsapp.activity'),
            when: t('detail.whatsapp.when'),
            customer: t('detail.whatsapp.customer'),
            phone: t('detail.whatsapp.phone'),
            pickup: t('detail.whatsapp.pickup'),
            vehicles: t('detail.whatsapp.vehicles'),
            people: t('detail.whatsapp.people'),
            notes: t('detail.whatsapp.notes'),
          }),
        )
      : null;

  const rows: [string, string | null][] = [
    [t('detail.when'), `${b.start.slice(0, 10)} ${b.start.slice(11)}–${b.end.slice(11)}`],
    [t('detail.activity'), b.activityName],
    isAgency ? [t('detail.provider'), b.providerName] : [t('detail.agency'), b.agencyName ?? t('direct')],
    [t('detail.guest'), b.leadGuestName],
    [t('detail.phone'), b.leadGuestPhone],
    [t('detail.transfer'), b.hasTransfer ? b.pickupPlace : t('detail.noTransfer')],
    [t('detail.notes'), b.notes],
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-display-xs font-semibold text-primary tabular-nums">
          {t('detail.number', { number: b.number })}
        </h1>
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
            {b.units > 0 && (
              <span className="text-secondary">
                {b.units} {t('form.perUnit')}
              </span>
            )}
            <span className="text-secondary">{t('form.peopleCount', { count: b.participants })}</span>
            {b.totalMinor === null ? (
              <p className="border-t border-secondary pt-2 text-tertiary">
                {t(isAgency ? 'detail.priceAgencyPending' : 'detail.priceProviderPending')}
              </p>
            ) : (
              <>
                {b.unitPriceMinor !== null && (
                  <div className="flex justify-between gap-4 text-secondary">
                    <span>{b.units > 0 ? t('detail.unitPriceResource') : t('detail.unitPricePerson')}</span>
                    <span className="tabular-nums">{formatLira(b.unitPriceMinor)} TL</span>
                  </div>
                )}
                <div className="flex justify-between gap-4 border-t border-secondary pt-2 font-semibold text-primary">
                  <span>{t('form.total')}</span>
                  <span className="tabular-nums">{formatLira(b.totalMinor)} TL</span>
                </div>
              </>
            )}
          </section>
          {error && <FormAlert>{error}</FormAlert>}
          {pricing ? (
            <PricePanel
              title={pricing === 'confirm' ? t('detail.confirmPriceTitle') : t('detail.approvePriceTitle')}
              byResource={approving ? approving.units > 0 : b.units > 0}
              count={
                approving
                  ? approving.units > 0
                    ? approving.units
                    : approving.participants
                  : b.units > 0
                    ? b.units
                    : b.participants
              }
              // Moving a booking priced per person to a resource count: the per-person rate is not a rate per resource,
              // so the agreed total is offered instead (ADR-0016).
              initialUnitMinor={converting ? null : (b.unitPriceMinor ?? suggested)}
              unitHint={suggested !== null && b.unitPriceMinor === null ? t('detail.suggestedPrice') : undefined}
              initialTotalMinor={converting ? b.totalMinor : null}
              submitLabel={pricing === 'confirm' ? t('detail.confirm') : t('detail.approveChange')}
              busy={busy}
              onCancel={() => setPricing(null)}
              onSubmit={(price) => void act(pricing, price)}
              onInvalid={(message) => setError(message)}
            />
          ) : cancelling ? (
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
                <Button size="md" onPress={() => setPricing('confirm')}>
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
              {whatsApp && (
                <Button
                  size="md"
                  color="secondary"
                  href={whatsApp}
                  target="_blank"
                  rel="noopener noreferrer"
                  iconLeading={WhatsAppIcon}
                >
                  {t('detail.whatsapp.button')}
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
                {change.units > 0
                  ? `${t('units', { count: change.units })} · ${t('people', { count: change.participants })}`
                  : t('people', { count: change.participants })}
              </p>
              {!cancelling && !pricing && (
                <div className="flex flex-wrap gap-3">
                  {canConfirm && (
                    <Button size="md" onPress={() => setPricing('change/approve')}>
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

/**
 * The provider's price for a booking (ADR-0014): per resource / per person, the total following the count unless typed
 * over. Used when confirming an agency request and approving its change.
 */
function PricePanel({
  title,
  byResource,
  count,
  initialUnitMinor,
  initialTotalMinor,
  unitHint,
  submitLabel,
  busy,
  onCancel,
  onSubmit,
  onInvalid,
}: {
  title: string;
  byResource: boolean;
  count: number;
  initialUnitMinor: number | null;
  initialTotalMinor: number | null;
  /** Shown under the price per resource (e.g. that it comes from the price definitions). */
  unitHint?: string;
  submitLabel: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (price: { unitPriceMinor: number | null; totalMinor: number | null }) => void;
  onInvalid: (message: string) => void;
}) {
  const t = useTranslations('bookings');
  const [unit, setUnit] = useState(initialUnitMinor !== null ? formatLira(initialUnitMinor) : '');
  const [total, setTotal] = useState(initialTotalMinor !== null ? formatLira(initialTotalMinor) : '');
  const [typed, setTyped] = useState(initialTotalMinor !== null);
  const unitMinor = parseLira(unit);
  const computed = unitMinor !== null && !Number.isNaN(unitMinor) ? formatLira(unitMinor * count) : '';
  const submit = () => {
    const totalMinor = typed && total.trim() ? parseLira(total) : null;
    if ((unitMinor !== null && Number.isNaN(unitMinor)) || (totalMinor !== null && Number.isNaN(totalMinor))) {
      return onInvalid(t('form.errors.amount'));
    }
    if (unitMinor === null && totalMinor === null) return onInvalid(t('form.errors.priceRequired'));
    onSubmit({ unitPriceMinor: unitMinor, totalMinor });
  };
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-brand bg-primary p-4 shadow-xs md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-md font-semibold text-primary">{title}</h2>
        <p className="text-sm text-tertiary">{t('detail.priceHint')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={byResource ? t('form.unitPriceResource') : t('form.unitPricePerson')}
          hint={unitHint}
          inputMode="decimal"
          placeholder="0"
          value={unit}
          onChange={(value) => {
            setUnit(value);
            setTyped(false);
          }}
        />
        <Input
          label={t('form.total')}
          hint={typed ? t('form.totalTypedHint') : byResource ? t('form.totalHint') : t('form.totalHintPerson')}
          inputMode="decimal"
          value={typed ? total : computed}
          onChange={(value) => {
            setTotal(value);
            setTyped(true);
          }}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="md" color="secondary" onPress={onCancel}>
          {t('form.cancel')}
        </Button>
        <Button size="md" isLoading={busy} onPress={submit}>
          {submitLabel}
        </Button>
      </div>
    </section>
  );
}
