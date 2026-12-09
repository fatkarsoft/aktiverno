'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRealtime } from '@/features/realtime/realtime-client';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest, type Problem } from '@/features/organizations/api-client';
import { formatLira, parseLira } from '@/features/shared/money';
import type { BookingView, Quote, SessionAvailability } from '@/modules/reservations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { cx } from '@/ui/utils/cx';

type ActivityOption = {
  id: string;
  name: string;
  bookingMode: 'SESSION' | 'RENTAL';
  bookingUnit: 'PARTICIPANT' | 'RESOURCE';
  categories: { code: string; name: string }[];
};

const REASONS = [
  'CAPACITY_EXCEEDED',
  'CUTOFF_PASSED',
  'SESSION_NOT_OPEN',
  'PRICE_MISSING',
  'ACTIVITY_NOT_ACTIVE',
  'RENTAL_RULES',
  'PARTICIPANTS_OUT_OF_RANGE',
  'BEYOND_HORIZON',
  'CHANGE_PENDING',
  'MODIFICATION_CUTOFF_PASSED',
  'VERSION_MISMATCH',
  'HOLD_EXPIRED',
  'BOOKING_STARTED',
] as const;

export type EditTarget = {
  bookingId: string;
  version: number;
  date: string;
  sessionId?: string;
  start?: string;
  end?: string;
  counts?: Record<string, string>;
  units?: string;
  manualTotal?: string;
  guest: { name: string; phone: string; pickup: string; notes: string; reference: string };
  /** Agency editing a confirmed booking: a change of time/amounts goes to the provider for approval. */
  needsApproval: boolean;
};

/**
 * New booking: activity → time → amounts → live price → guest → confirm. Provider staff book their own activities
 * (`apiBase` = /api/v1, confirmed at once, SPR-006); agencies send a request to a provider (`apiBase` =
 * /api/v1/providers/{id}, pending until the provider confirms, SPR-007).
 */
export function NewBookingForm({
  organizationId,
  activities,
  today,
  canOverride,
  canCreate,
  apiBase = '/api/v1',
  forAgency = false,
  backHref = '/bookings',
  initialActivityId,
  edit,
  availabilityChannel,
}: {
  organizationId: string;
  activities: ActivityOption[];
  today: string;
  canOverride: boolean;
  canCreate: boolean;
  apiBase?: string;
  forAgency?: boolean;
  backHref?: string;
  initialActivityId?: string;
  /** Modify an existing booking (S8): its values prefill the form; only what changed is sent. */
  edit?: EditTarget;
  /** Realtime channel announcing availability changes of these activities (S9). */
  availabilityChannel?: string;
}) {
  const t = useTranslations('bookings.form');
  const router = useRouter();
  const headers = { 'x-organization-id': organizationId };
  const [activityId, setActivityId] = useState(
    activities.find((a) => a.id === initialActivityId)?.id ?? activities[0]?.id ?? '',
  );
  const activity = activities.find((a) => a.id === activityId);
  const [date, setDate] = useState(edit?.date ?? today);
  // Async results are stored with the request they answer; a stale answer is simply not shown.
  const [sessionsFor, setSessionsFor] = useState<{ key: string; data: SessionAvailability[] } | null>(null);
  const [sessionId, setSessionId] = useState(edit?.sessionId ?? '');
  const [start, setStart] = useState(edit?.start ?? '10:00');
  const [end, setEnd] = useState(edit?.end ?? '11:00');
  const [counts, setCounts] = useState<Record<string, string>>(edit?.counts ?? {});
  const [units, setUnits] = useState(edit?.units ?? '1');
  const [quoteFor, setQuoteFor] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [manualTotal, setManualTotal] = useState(edit?.manualTotal ?? '');
  const [guest, setGuest] = useState(edit?.guest ?? { name: '', phone: '', pickup: '', notes: '', reference: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form: a double click or a retry after a network error never books twice.
  const idempotencyKey = useRef(crypto.randomUUID());

  // Live availability (S9): any availability change of the provider (activities can share resource pools) → refetch
  // times and the price check. While the channel is not live, poll every minute; when it becomes live, catch up once.
  const [availabilityTick, setAvailabilityTick] = useState(0);
  const availabilityLive = useRealtime(availabilityChannel ?? null, ['availability.changed'], () =>
    setAvailabilityTick((n) => n + 1),
  );
  useEffect(() => {
    if (availabilityLive) {
      queueMicrotask(() => setAvailabilityTick((n) => n + 1));
      return;
    }
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') setAvailabilityTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(interval);
  }, [availabilityLive]);

  const messageFor = (problem: Problem) => {
    const reason = (problem as { reason?: string }).reason ?? (problem as { code?: string }).code;
    if (reason && (REASONS as readonly string[]).includes(reason))
      return t(`errors.${reason}` as 'errors.CAPACITY_EXCEEDED');
    if (problem.status === 422) return t('errors.validation');
    if (problem.status === 403) return t('errors.forbidden');
    return t('errors.generic');
  };

  // Times of the chosen day (sessions).
  const sessionsKey = activity?.bookingMode === 'SESSION' && date ? `${activity.id}|${date}` : null;
  const sessions = sessionsFor && sessionsFor.key === sessionsKey ? sessionsFor.data : null;
  useEffect(() => {
    if (!sessionsKey) return;
    const [id] = sessionsKey.split('|');
    void apiRequest<{ data: SessionAvailability[] }>(
      `${apiBase}/activities/${id}/availability/sessions?from=${date}&to=${date}`,
      { method: 'GET' },
    ).then((result) => setSessionsFor({ key: sessionsKey, data: result.ok ? result.data.data : [] }));
  }, [sessionsKey, date, apiBase, availabilityTick]);

  const slot = useMemo(() => {
    if (!activity) return null;
    let amounts: { lines: { categoryCode: string; quantity: number }[] } | { units: number };
    if (activity.bookingUnit === 'PARTICIPANT') {
      const lines = activity.categories
        .map((c) => ({ categoryCode: c.code, quantity: Number(counts[c.code] || 0) }))
        .filter((l) => l.quantity > 0);
      if (lines.length === 0) return null;
      amounts = { lines };
    } else {
      if (!(Number(units) > 0)) return null;
      amounts = { units: Number(units) };
    }
    if (activity.bookingMode === 'SESSION') {
      return sessionId ? { activityId: activity.id, sessionId, ...amounts } : null;
    }
    const endDate = end === '00:00' ? nextDay(date) : date;
    return { activityId: activity.id, start: `${date}T${start}`, end: `${endDate}T${end}`, ...amounts };
  }, [activity, counts, units, sessionId, date, start, end]);

  // Live price and feasibility.
  const quoteKey = slot ? JSON.stringify(slot) : null;
  // Editing: the slot is sent (and re-planned) only when it differs from the booking's current one.
  const [initialSlotKey] = useState(quoteKey);
  const slotChanged = !edit || quoteKey !== initialSlotKey;
  const quoteUrl = edit ? `/api/v1/bookings/${edit.bookingId}/quote-change` : `${apiBase}/bookings/quote`;
  const quote = quoteFor && quoteFor.key === quoteKey ? quoteFor.quote : null;
  const quoteError = quoteFor && quoteFor.key === quoteKey ? quoteFor.error : null;
  useEffect(() => {
    // Editing guest details only: nothing to re-plan or re-price.
    if (!quoteKey || !slotChanged) return;
    const timer = setTimeout(() => {
      const body = JSON.parse(quoteKey) as Record<string, unknown>;
      if (edit) delete body.activityId;
      void apiRequest<Quote>(quoteUrl, { method: 'POST', body, headers }).then((result) =>
        setQuoteFor({
          key: quoteKey,
          quote: result.ok ? result.data : null,
          error: result.ok ? null : messageFor(result.problem),
        }),
      );
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- headers and messages are derived from stable props
  }, [quoteKey, availabilityTick]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slot) return;
    const total = manualTotal.trim() ? parseLira(manualTotal) : null;
    if (total !== null && Number.isNaN(total)) return setError(t('errors.amount'));
    setBusy(true);
    setError(null);
    const guestFields = {
      leadGuestName: guest.name.trim(),
      leadGuestPhone: guest.phone.trim(),
      pickupInfo: guest.pickup.trim() || null,
      notes: guest.notes.trim() || null,
      ...(forAgency ? { agencyReference: guest.reference.trim() || null } : {}),
    };
    try {
      if (edit) {
        const { activityId: _activity, ...slotFields } = slot;
        const result = await apiRequest<BookingView>(`/api/v1/bookings/${edit.bookingId}`, {
          method: 'PATCH',
          headers,
          body: {
            expectedVersion: edit.version,
            ...guestFields,
            ...(slotChanged ? slotFields : {}),
            // A manual total is sent only when edited: after a change of time/amounts the price is recalculated.
            ...(canOverride && manualTotal !== (edit.manualTotal ?? '') ? { totalMinor: total } : {}),
          },
        });
        if (!result.ok) return setError(messageFor(result.problem));
        router.push(`/bookings/${edit.bookingId}`);
        router.refresh();
        return;
      }
      const response = await fetch(`${apiBase}/bookings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey.current, ...headers },
        body: JSON.stringify({ ...slot, ...guestFields, ...(total !== null ? { totalMinor: total } : {}) }),
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        // Only a definite refusal (4xx) proves nothing was booked; then a retry with other values needs a new key.
        // After a server error the booking may exist: keep the key so a retry returns it instead of booking twice.
        if (response.status < 500) idempotencyKey.current = crypto.randomUUID();
        return setError(messageFor({ ...(body as object), status: response.status }));
      }
      router.push(`/bookings/${(body as BookingView).id}`);
      router.refresh();
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  if (activities.length === 0) return <FormAlert tone="info">{t('noActivities')}</FormAlert>;
  if (!canCreate) return <FormAlert tone="info">{t('noPermission')}</FormAlert>;

  const section = 'flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6';
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] 2xl:grid-cols-[minmax(0,1fr)_440px]"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <section className={section}>
          <h2 className="text-md font-semibold text-primary">{t('when')}</h2>
          <NativeSelect
            label={t('activity')}
            value={activityId}
            onChange={(event) => {
              setActivityId(event.target.value);
              setCounts({});
              setSessionId('');
            }}
            options={activities.map((a) => ({ value: a.id, label: a.name }))}
            disabled={!!edit}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label={t('date')}
              type="date"
              value={date}
              onChange={(value) => {
                setDate(value);
                setSessionId('');
              }}
              isRequired
              hideRequiredIndicator
            />
            {activity?.bookingMode === 'RENTAL' && (
              <>
                <Input
                  label={t('start')}
                  type="time"
                  value={start}
                  onChange={setStart}
                  isRequired
                  hideRequiredIndicator
                />
                <Input label={t('end')} type="time" value={end} onChange={setEnd} isRequired hideRequiredIndicator />
              </>
            )}
          </div>
          {activity?.bookingMode === 'SESSION' && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-secondary">{t('time')}</span>
              {sessions === null ? (
                <span className="text-sm text-tertiary">{t('loading')}</span>
              ) : sessions.length === 0 ? (
                <span className="text-sm text-tertiary">{t('noTimes')}</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sessions.map((s) => (
                    <button
                      key={s.sessionId}
                      type="button"
                      disabled={!s.bookable}
                      onClick={() => setSessionId(s.sessionId)}
                      className={cx(
                        'flex flex-col items-start rounded-lg border px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
                        sessionId === s.sessionId
                          ? 'border-brand bg-brand-primary text-brand-secondary'
                          : 'border-secondary hover:bg-primary_hover',
                      )}
                    >
                      <span className="font-semibold tabular-nums">{s.start.slice(11)}</span>
                      <span className="text-xs text-tertiary">
                        {s.bookable
                          ? s.remaining === null
                            ? t('open')
                            : t('left', { count: s.remaining })
                          : t(`unavailable.${s.reason ?? 'FULL'}`)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        <section className={section}>
          <h2 className="text-md font-semibold text-primary">{t('what')}</h2>
          {activity?.bookingUnit === 'PARTICIPANT' ? (
            <div className="grid gap-4 sm:grid-cols-3">
              {activity.categories.map((c) => (
                <Input
                  key={c.code}
                  label={c.name}
                  type="number"
                  value={counts[c.code] ?? ''}
                  placeholder="0"
                  onChange={(v) => setCounts((current) => ({ ...current, [c.code]: v }))}
                />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <Input label={t('units')} type="number" value={units} onChange={setUnits} />
            </div>
          )}
        </section>

        <section className={section}>
          <h2 className="text-md font-semibold text-primary">{t('guest')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label={t('guestName')}
              value={guest.name}
              onChange={(name) => setGuest((g) => ({ ...g, name }))}
              isRequired
              hideRequiredIndicator
              maxLength={120}
            />
            <Input
              label={t('guestPhone')}
              type="tel"
              placeholder="+90 5xx xxx xx xx"
              value={guest.phone}
              onChange={(phone) => setGuest((g) => ({ ...g, phone }))}
              isRequired
              hideRequiredIndicator
              maxLength={40}
            />
            <Input
              label={t('pickup')}
              value={guest.pickup}
              onChange={(pickup) => setGuest((g) => ({ ...g, pickup }))}
              maxLength={500}
            />
            <Input
              label={t('notes')}
              value={guest.notes}
              onChange={(notes) => setGuest((g) => ({ ...g, notes }))}
              maxLength={2000}
            />
            {forAgency && (
              <Input
                label={t('agencyReference')}
                value={guest.reference}
                onChange={(reference) => setGuest((g) => ({ ...g, reference }))}
                maxLength={60}
              />
            )}
          </div>
        </section>
      </div>
      {/* Wide screens: price summary and actions stay in view on the right (owner request 2026-12-09). */}
      <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-24">
        <section className={section}>
          <h2 className="text-md font-semibold text-primary">{t('summary')}</h2>
          {!quote && !quoteError && <p className="text-sm text-tertiary">{t('summaryEmpty')}</p>}
          {quoteError && <FormAlert>{quoteError}</FormAlert>}
          {quote && (
            <div className="flex flex-col gap-1 rounded-lg bg-secondary_subtle px-4 py-3 text-sm">
              {quote.lines.map((l) => (
                <div key={l.categoryCode ?? 'unit'} className="flex justify-between gap-4 text-secondary">
                  <span>
                    {l.quantity} × {l.categoryName ?? t('perUnit')}
                  </span>
                  <span className="tabular-nums">{formatLira(l.quantity * l.unitPriceMinor)} TL</span>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-secondary pt-1 font-semibold text-primary">
                <span>{t('total')}</span>
                <span className="tabular-nums">{formatLira(quote.listTotalMinor)} TL</span>
              </div>
            </div>
          )}
          {canOverride && (quote || !slotChanged) && (
            <div className="flex flex-col gap-4">
              <Input
                label={t('manualTotal')}
                hint={t('manualTotalHint')}
                inputMode="decimal"
                value={manualTotal}
                onChange={setManualTotal}
              />
            </div>
          )}
        </section>
        {edit?.needsApproval && slotChanged && <FormAlert tone="info">{t('changeHint')}</FormAlert>}
        {forAgency && !edit && <FormAlert tone="info">{t('requestHint')}</FormAlert>}
        {error && <FormAlert>{error}</FormAlert>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end xl:flex-col-reverse xl:items-stretch">
          <Button color="secondary" size="lg" href={backHref}>
            {t('cancel')}
          </Button>
          <Button type="submit" size="lg" isLoading={busy} isDisabled={slotChanged && !quote} showTextWhileLoading>
            {edit
              ? edit.needsApproval && slotChanged
                ? t('submitChangeRequest')
                : t('save')
              : forAgency
                ? t('submitRequest')
                : t('submit')}
          </Button>
        </div>
      </aside>
    </form>
  );
}

const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
