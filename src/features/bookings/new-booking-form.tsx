'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRealtime } from '@/features/realtime/realtime-client';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest, type Problem } from '@/features/organizations/api-client';
import { formatLira, parseLira } from '@/features/shared/money';
import type { BookingView, Quote, SessionAvailability, SlotAvailability } from '@/modules/reservations/contracts/views';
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
  'PRICE_REQUIRED',
  'TOTAL_TOO_LARGE',
  'PARTICIPANTS_REQUIRED',
  'PRICE_ON_CONFIRM',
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
  /** People of a booking by resource count (e.g. 5 people on 3 ATVs). */
  people?: string;
  /** The provider's price (ADR-0014), in lira as typed; absent on agency edits and unpriced requests. */
  unitPrice?: string;
  total?: string;
  /** The provider may price this booking now (not a pending agency request: that is priced on confirmation). */
  priceable: boolean;
  guest: { name: string; phone: string; pickup: string; notes: string; reference: string };
  /** Agency editing a confirmed booking: a change of time/amounts goes to the provider for approval. */
  needsApproval: boolean;
};

/**
 * New booking: activity → time → amounts → availability → guest → price → confirm. Provider staff book their own
 * activities at the price they enter (`apiBase` = /api/v1, confirmed at once); agencies send a request without a price
 * (`apiBase` = /api/v1/providers/{id}): the provider prices it when confirming (ADR-0014).
 */
export function NewBookingForm({
  organizationId,
  activities,
  today,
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
  // Rentals (ADR-0015): a start time picked from the day's free slots; the end follows from the activity's duration.
  const [start, setStart] = useState(edit?.start ?? '');
  const [end, setEnd] = useState(edit?.end ?? '');
  const [slotsFor, setSlotsFor] = useState<{ key: string; data: SlotAvailability[] } | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>(edit?.counts ?? {});
  const [units, setUnits] = useState(edit?.units ?? '1');
  const [quoteFor, setQuoteFor] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [people, setPeople] = useState(edit?.people ?? '');
  // The provider's price (ADR-0014): per resource / per person; the total follows unless typed over.
  const canPrice = !forAgency && (edit ? edit.priceable : true);
  const [unitPrice, setUnitPrice] = useState(edit?.unitPrice ?? '');
  const [total, setTotal] = useState(edit?.total ?? '');
  const [totalTyped, setTotalTyped] = useState(Boolean(edit?.total && !edit?.unitPrice));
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

  // Start times of the chosen day with the vehicles still free (rentals). Times past the sales cut-off are not shown.
  const editingId = edit?.bookingId;
  const slotsKey = activity?.bookingMode === 'RENTAL' && date ? `${activity.id}|${date}` : null;
  const daySlots = slotsFor && slotsFor.key === slotsKey ? slotsFor.data : null;
  useEffect(() => {
    if (!slotsKey) return;
    const [id] = slotsKey.split('|');
    // Editing: the booking's own vehicles count as free, so its current time and overlapping times stay selectable.
    const own = editingId ? `&bookingId=${editingId}` : '';
    void apiRequest<{ data: SlotAvailability[] }>(`${apiBase}/activities/${id}/availability/slots?date=${date}${own}`, {
      method: 'GET',
    }).then((result) =>
      setSlotsFor({
        key: slotsKey,
        data: result.ok ? result.data.data.filter((s) => s.reason !== 'CUTOFF_PASSED') : [],
      }),
    );
  }, [slotsKey, date, apiBase, availabilityTick, editingId]);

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
    if (!start || !end) return null;
    const endDate = end === '00:00' ? nextDay(date) : date;
    return { activityId: activity.id, start: `${date}T${start}`, end: `${endDate}T${end}`, ...amounts };
  }, [activity, counts, units, sessionId, date, start, end]);

  // Total shown while only the unit price is typed: unit × resources (by resource count) or × people.
  const priceCount =
    activity?.bookingUnit === 'RESOURCE'
      ? Number(units) || 0
      : Object.values(counts).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const unitMinorShown = parseLira(unitPrice);
  const computedTotal =
    unitMinorShown !== null && !Number.isNaN(unitMinorShown) ? formatLira(unitMinorShown * priceCount) : '';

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
    const unitMinor = unitPrice.trim() ? parseLira(unitPrice) : null;
    const totalMinor = totalTyped && total.trim() ? parseLira(total) : null;
    if ((unitMinor !== null && Number.isNaN(unitMinor)) || (totalMinor !== null && Number.isNaN(totalMinor))) {
      return setError(t('errors.amount'));
    }
    const priceFields = { unitPriceMinor: unitMinor, totalMinor };
    if (canPrice && unitMinor === null && totalMinor === null) return setError(t('errors.priceRequired'));
    const byResource = activity?.bookingUnit === 'RESOURCE';
    const peopleCount = Number(people);
    if (byResource && !(peopleCount > 0)) return setError(t('errors.peopleRequired'));
    setBusy(true);
    setError(null);
    const guestFields = {
      leadGuestName: guest.name.trim(),
      leadGuestPhone: guest.phone.trim(),
      pickupInfo: guest.pickup.trim() || null,
      notes: guest.notes.trim() || null,
      ...(forAgency ? { agencyReference: guest.reference.trim() || null } : {}),
      ...(byResource ? { participants: peopleCount } : {}),
    };
    const priceChanged = unitPrice !== (edit?.unitPrice ?? '') || (totalTyped ? total : '') !== (edit?.total ?? '');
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
            // The price is sent only when edited: otherwise a price per resource / per person follows the new count.
            ...(canPrice && priceChanged ? priceFields : {}),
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
        body: JSON.stringify({ ...slot, ...guestFields, ...(canPrice ? priceFields : {}) }),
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
              setStart('');
              setEnd('');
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
                setStart('');
                setEnd('');
              }}
              isRequired
              hideRequiredIndicator
            />
          </div>
          {activity?.bookingMode === 'RENTAL' && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-secondary">{t('time')}</span>
              {daySlots === null ? (
                <span className="text-sm text-tertiary">{t('loading')}</span>
              ) : daySlots.length === 0 ? (
                <span className="text-sm text-tertiary">{t('noTimes')}</span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {daySlots.map((s) => {
                    const startTime = s.start.slice(11);
                    const selected = start === startTime;
                    const wanted = Number(units) || 1;
                    const enough = s.remaining === null || s.remaining >= wanted;
                    return (
                      <button
                        key={s.start}
                        type="button"
                        disabled={!s.bookable || (!enough && !selected)}
                        onClick={() => {
                          setStart(startTime);
                          setEnd(s.end.slice(11));
                        }}
                        className={cx(
                          'flex flex-col items-start rounded-lg border px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
                          selected
                            ? 'border-brand bg-brand-primary text-brand-secondary'
                            : 'border-secondary hover:bg-primary_hover',
                        )}
                      >
                        <span className="font-semibold tabular-nums">
                          {startTime}–{s.end.slice(11)}
                        </span>
                        <span className="text-xs text-tertiary">
                          {!s.bookable
                            ? t(`unavailable.${s.reason ?? 'FULL'}`)
                            : s.remaining === null
                              ? t('open')
                              : enough
                                ? t('vehiclesLeft', { count: s.remaining })
                                : t('notEnough', { count: s.remaining })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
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
              <Input label={t('people')} type="number" value={people} placeholder="0" onChange={setPeople} />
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
            <div className="flex flex-col gap-1 rounded-lg bg-secondary_subtle px-4 py-3 text-sm text-secondary">
              {quote.lines.map((l) => (
                <span key={l.categoryCode ?? 'unit'}>
                  {l.categoryName ? `${l.quantity} × ${l.categoryName}` : `${l.quantity} ${t('perUnit')}`}
                </span>
              ))}
              {activity?.bookingUnit === 'RESOURCE' && Number(people) > 0 && (
                <span>{t('peopleCount', { count: Number(people) })}</span>
              )}
            </div>
          )}
          {canPrice && (quote || !slotChanged) && (
            <div className="flex flex-col gap-4">
              <Input
                label={activity?.bookingUnit === 'RESOURCE' ? t('unitPriceResource') : t('unitPricePerson')}
                inputMode="decimal"
                placeholder="0"
                value={unitPrice}
                onChange={(value) => {
                  setUnitPrice(value);
                  setTotalTyped(false);
                }}
              />
              <Input
                label={t('total')}
                hint={totalTyped ? t('totalTypedHint') : t('totalHint')}
                inputMode="decimal"
                value={totalTyped ? total : computedTotal}
                onChange={(value) => {
                  setTotal(value);
                  setTotalTyped(true);
                }}
              />
            </div>
          )}
          {forAgency && <p className="text-sm text-tertiary">{t('priceOnConfirm')}</p>}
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
