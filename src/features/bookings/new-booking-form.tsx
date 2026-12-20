'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRealtime } from '@/features/realtime/realtime-client';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest, type Problem } from '@/features/organizations/api-client';
import { formatLira, parseLira } from '@/features/shared/money';
import type { BookingView, Quote, SlotAvailability } from '@/modules/reservations/contracts/views';
import { ridersRange } from '@/modules/reservations/contracts/rules';
import { formatPhone } from '@/shared/phone';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { TextArea } from '@/ui/components/base/textarea/textarea';
import { Toggle } from '@/ui/components/base/toggle/toggle';
import { cx } from '@/ui/utils/cx';

/** `type` decides the people rule (ATV: `ridersRange`). */
type ActivityOption = { id: string; name: string; type: string };

const REASONS = [
  'CAPACITY_EXCEEDED',
  'CUTOFF_PASSED',
  'PRICE_REQUIRED',
  'TOTAL_TOO_LARGE',
  'PRICE_ON_CONFIRM',
  'ACTIVITY_NOT_ACTIVE',
  'NOT_A_START_TIME',
  'NO_POOL',
  'UNITS_REQUIRED',
  'SLOT_CHANGED',
  'PARTICIPANTS_BILLED',
  'BEYOND_HORIZON',
  'CHANGE_PENDING',
  'MODIFICATION_CUTOFF_PASSED',
  'VERSION_MISMATCH',
  'HOLD_EXPIRED',
  'BOOKING_STARTED',
  'PARTICIPANTS_PER_VEHICLE',
  'PICKUP_PLACE_REQUIRED',
] as const;

export type GuestFields = { name: string; phone: string; notes: string; hasTransfer: boolean; pickupPlace: string };

export type EditTarget = {
  bookingId: string;
  version: number;
  date: string;
  /** Start time `HH:mm`. */
  start: string;
  /** Resources booked; empty for bookings made per person before ADR-0015 (a new time then needs a count). */
  units: string;
  /** People coming (e.g. 5 people on 3 ATVs). */
  people: string;
  /** The provider's price (ADR-0014), in lira as typed; absent on agency edits and unpriced requests. */
  unitPrice?: string;
  total?: string;
  /** The provider may price this booking now (not a pending agency request: that is priced on confirmation). */
  priceable: boolean;
  guest: GuestFields;
  /** Agency editing a confirmed booking: a change of time/amounts goes to the provider for approval. */
  needsApproval: boolean;
};

/**
 * New booking: activity → day → start time (with free resources) → resources and people → guest → price → confirm. Provider staff book their own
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
  // A start time picked from the day's free slots (ADR-0015); the end follows from the activity's duration. Async
  // results are stored with the request they answer; a stale answer is simply not shown.
  const [start, setStart] = useState(edit?.start ?? '');
  const [slotsFor, setSlotsFor] = useState<{ key: string; data: SlotAvailability[] } | null>(null);
  const [units, setUnits] = useState(edit ? edit.units : '1');
  const [quoteFor, setQuoteFor] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [people, setPeople] = useState(edit?.people ?? '');
  // ATV: 2 riders per vehicle, one vehicle may carry one (owner rule 2026-12-20; the API checks it too).
  const activityType = activities.find((a) => a.id === activityId)?.type ?? '';
  const riders = ridersRange(activityType, Number(units) || 0);
  const peopleOutOfRange =
    riders !== null && people.trim() !== '' && (Number(people) < riders.min || Number(people) > riders.max);
  // The provider's price (ADR-0014): per resource; the total follows unless typed over.
  const canPrice = !forAgency && (edit ? edit.priceable : true);
  const [unitPrice, setUnitPrice] = useState(edit?.unitPrice ?? '');
  const [total, setTotal] = useState(edit?.total ?? '');
  const [totalTyped, setTotalTyped] = useState(Boolean(edit?.total && !edit?.unitPrice));
  const [guest, setGuest] = useState<GuestFields>(
    edit?.guest ?? { name: '', phone: '', notes: '', hasTransfer: false, pickupPlace: '' },
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form: a double click or a retry after a network error never books twice.
  const idempotencyKey = useRef(crypto.randomUUID());
  // A create whose outcome is unknown (server error or lost response): the next save resends exactly this request
  // with the same key, so a booking that was made is returned, even if a fresh quote now says the time is full.
  const [unsettled, setUnsettled] = useState<string | null>(null);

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

  // Start times of the chosen day with the vehicles still free (rentals). Times past the sales cut-off are not shown.
  const editingId = edit?.bookingId;
  const slotsKey = activity && date ? `${activity.id}|${date}` : null;
  const daySlots = slotsFor && slotsFor.key === slotsKey ? slotsFor.data : null;
  // Only the latest request may answer: an older response (same day, before a refresh) arriving last is dropped.
  const slotsSeq = useRef(0);
  useEffect(() => {
    if (!slotsKey) return;
    const seq = ++slotsSeq.current;
    const [id] = slotsKey.split('|');
    // Editing: the booking's own vehicles count as free, so its current time and overlapping times stay selectable.
    const own = editingId ? `&bookingId=${editingId}` : '';
    void apiRequest<{ data: SlotAvailability[] }>(`${apiBase}/activities/${id}/availability/slots?date=${date}${own}`, {
      method: 'GET',
    }).then((result) => {
      if (seq !== slotsSeq.current) return;
      setSlotsFor({
        key: slotsKey,
        data: result.ok ? result.data.data.filter((s) => s.reason !== 'CUTOFF_PASSED') : [],
      });
    });
  }, [slotsKey, date, apiBase, availabilityTick, editingId]);

  // Editing: only what differs from the booking is sent (a new count alone keeps the booking's own interval). A change
  // is complete only with a start and a resource count (bookings made per person before ADR-0015 have none yet).
  const moved = !edit || date !== edit.date || start !== edit.start;
  const resized = !edit || units !== edit.units;
  const slotChanged = moved || resized;
  const slot = useMemo(() => {
    if (!activity || !start || !(Number(units) > 0) || !slotChanged) return null;
    if (!edit) return { activityId: activity.id, start: `${date}T${start}`, units: Number(units) };
    return { ...(moved ? { start: `${date}T${start}` } : {}), units: Number(units) };
  }, [activity, date, start, units, slotChanged, moved, edit]);

  // Total shown while only the unit price is typed: unit × resources; a booking still priced per person (made before
  // ADR-0015, no resource count) counts people until it gets a resource count.
  const perPerson = !!edit && edit.units === '' && !(Number(units) > 0);
  const priceCount = perPerson ? Number(people) || 0 : Number(units) || 0;
  const unitMinorShown = parseLira(unitPrice);
  const computedTotal =
    unitMinorShown !== null && !Number.isNaN(unitMinorShown) ? formatLira(unitMinorShown * priceCount) : '';

  // Live feasibility.
  const quoteSeq = useRef(0);
  const quoteKey = slot ? JSON.stringify(slot) : null;
  const quoteUrl = edit ? `/api/v1/bookings/${edit.bookingId}/quote-change` : `${apiBase}/bookings/quote`;
  const quote = quoteFor && quoteFor.key === quoteKey ? quoteFor.quote : null;
  const quoteError = quoteFor && quoteFor.key === quoteKey ? quoteFor.error : null;
  useEffect(() => {
    // Editing guest details only: nothing to re-plan or re-price.
    if (!quoteKey) return;
    const timer = setTimeout(() => {
      const seq = ++quoteSeq.current;
      const body = JSON.parse(quoteKey) as Record<string, unknown>;
      void apiRequest<Quote>(quoteUrl, { method: 'POST', body, headers }).then((result) => {
        // Only the latest quote request may answer (a refresh or a refused save makes earlier ones stale).
        if (seq !== quoteSeq.current) return;
        setQuoteFor({
          key: quoteKey,
          quote: result.ok ? result.data : null,
          error: result.ok ? null : messageFor(result.problem),
        });
      });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- headers and messages are derived from stable props
  }, [quoteKey, availabilityTick]);

  // The interval the user was shown is out of date (the duration changed): drop that quote and fetch the day and a
  // new quote, so the next save sends the end that is shown then.
  const failWith = (problem: Problem) => {
    if ((problem as { reason?: string }).reason === 'SLOT_CHANGED') {
      quoteSeq.current += 1; // a quote already on its way carries the refused end
      setQuoteFor(null);
      setAvailabilityTick((n) => n + 1);
    }
    setError(messageFor(problem));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!edit && unsettled) return void create(unsettled);
    if (slotChanged && !(Number(units) > 0)) return setError(t('errors.UNITS_REQUIRED'));
    if (slotChanged && !quote) return;
    const unitMinor = unitPrice.trim() ? parseLira(unitPrice) : null;
    const totalMinor = totalTyped && total.trim() ? parseLira(total) : null;
    if ((unitMinor !== null && Number.isNaN(unitMinor)) || (totalMinor !== null && Number.isNaN(totalMinor))) {
      return setError(t('errors.amount'));
    }
    const priceFields = { unitPriceMinor: unitMinor, totalMinor };
    if (canPrice && unitMinor === null && totalMinor === null) return setError(t('errors.priceRequired'));
    const peopleCount = Number(people);
    if (!(peopleCount > 0)) return setError(t('errors.peopleRequired'));
    if (riders && (peopleCount < riders.min || peopleCount > riders.max))
      return setError(t('errors.ridersRange', { min: riders.min, max: riders.max, units: Number(units) }));
    const phone = formatPhone(guest.phone);
    if (!phone || guest.name.trim().length < 2) return setError(t('errors.customer'));
    if (guest.hasTransfer && guest.pickupPlace.trim().length < 2) return setError(t('errors.pickupPlace'));
    setBusy(true);
    setError(null);
    const guestFields = {
      leadGuestName: guest.name.trim(),
      leadGuestPhone: phone,
      notes: guest.notes.trim() || null,
      hasTransfer: guest.hasTransfer,
      pickupPlace: guest.hasTransfer ? guest.pickupPlace.trim() : null,
      participants: peopleCount,
    };
    const priceChanged = unitPrice !== (edit?.unitPrice ?? '') || (totalTyped ? total : '') !== (edit?.total ?? '');
    try {
      // The end the user was shown: the server refuses the write if the duration changed meanwhile (SLOT_CHANGED).
      const slotFields = slot && quote ? { ...slot, ...('start' in slot ? { end: quote.end } : {}) } : {};
      if (edit) {
        const result = await apiRequest<BookingView>(`/api/v1/bookings/${edit.bookingId}`, {
          method: 'PATCH',
          headers,
          body: {
            expectedVersion: edit.version,
            ...guestFields,
            ...slotFields,
            // The price is sent only when edited: otherwise a price per resource follows the new count.
            ...(canPrice && priceChanged ? priceFields : {}),
          },
        });
        if (!result.ok) return failWith(result.problem);
        router.push(`/bookings/${edit.bookingId}`);
        router.refresh();
        return;
      }
      await create(JSON.stringify({ ...slotFields, ...guestFields, ...(canPrice ? priceFields : {}) }), true);
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  const create = async (payload: string, nested = false) => {
    if (!nested) {
      setBusy(true);
      setError(null);
    }
    // Until an answer settles it, this exact request is what a retry sends (see `unsettled`).
    setUnsettled(payload);
    try {
      const response = await fetch(`${apiBase}/bookings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey.current, ...headers },
        body: payload,
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        // Only a definite refusal (4xx) proves nothing was booked; then a retry with other values needs a new key.
        // After a server error the booking may exist: keep the key and the request so a retry returns it.
        if (response.status < 500) {
          idempotencyKey.current = crypto.randomUUID();
          setUnsettled(null);
        }
        return failWith({ ...(body as object), status: response.status } as Problem);
      }
      setUnsettled(null);
      router.push(`/bookings/${(body as BookingView).id}`);
      router.refresh();
    } catch {
      setError(t('errors.generic'));
    } finally {
      if (!nested) setBusy(false);
    }
  };

  if (activities.length === 0) return <FormAlert tone="info">{t('noActivities')}</FormAlert>;
  if (!canCreate) return <FormAlert tone="info">{t('noPermission')}</FormAlert>;

  // One card (owner request 2026-12-20): the fields sit side by side in two short blocks, and the summary with price and
  // actions is a footer under them that sticks to the bottom of the window, so a booking is entered without scrolling.
  const block = 'flex flex-col gap-4 p-4 md:px-6 md:py-5';
  const heading = 'text-sm font-semibold text-primary';
  const showPrice = canPrice && (quote || !slotChanged);
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="flex flex-col divide-y divide-secondary rounded-xl border border-secondary bg-primary shadow-xs"
    >
      <section className={block}>
        <h2 className={heading}>{t('when')}</h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="col-span-2 sm:col-span-1">
            <NativeSelect
              label={t('activity')}
              value={activityId}
              onChange={(event) => {
                setActivityId(event.target.value);
                setStart('');
              }}
              options={activities.map((a) => ({ value: a.id, label: a.name }))}
              disabled={!!edit}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <Input
              label={t('date')}
              type="date"
              value={date}
              onChange={(value) => {
                setDate(value);
                setStart('');
              }}
              isRequired
              hideRequiredIndicator
            />
          </div>
          <Input label={t('units')} type="number" value={units} onChange={setUnits} />
          <Input
            label={t('people')}
            type="number"
            value={people}
            placeholder="0"
            onChange={setPeople}
            hint={riders ? t('ridersHint', { min: riders.min, max: riders.max }) : undefined}
            isInvalid={peopleOutOfRange}
          />
        </div>
        {activity && (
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
                  const enough = s.remaining >= wanted;
                  return (
                    <button
                      key={s.start}
                      type="button"
                      disabled={!s.bookable || (!enough && !selected)}
                      onClick={() => setStart(startTime)}
                      className={cx(
                        'flex flex-col items-start rounded-lg border px-3 py-1.5 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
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
      </section>

      <section className={block}>
        <h2 className={heading}>{t('customer')}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_minmax(0,1.4fr)]">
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
            placeholder="0555 111 22 33"
            value={guest.phone}
            onChange={(phone) => setGuest((g) => ({ ...g, phone }))}
            onBlur={() => setGuest((g) => ({ ...g, phone: formatPhone(g.phone) ?? g.phone }))}
            isRequired
            hideRequiredIndicator
            isInvalid={guest.phone.trim() !== '' && !formatPhone(guest.phone)}
            hint={guest.phone.trim() !== '' && !formatPhone(guest.phone) ? t('phoneHint') : undefined}
            maxLength={40}
          />
          {/* Lines the switch up with the inputs (their label is 20 px plus a 6 px gap). */}
          <div className="flex items-center sm:h-10 lg:mt-[26px]">
            <Toggle
              label={t('transfer')}
              isSelected={guest.hasTransfer}
              onChange={(hasTransfer) => setGuest((g) => ({ ...g, hasTransfer }))}
            />
          </div>
          {guest.hasTransfer ? (
            <Input
              label={t('pickupPlace')}
              placeholder={t('pickupPlacePlaceholder')}
              value={guest.pickupPlace}
              onChange={(pickupPlace) => setGuest((g) => ({ ...g, pickupPlace }))}
              isRequired
              hideRequiredIndicator
              maxLength={200}
              autoFocus
            />
          ) : (
            <p className="hidden text-sm text-tertiary lg:mt-[26px] lg:flex lg:h-10 lg:items-center">
              {t('transferHint')}
            </p>
          )}
        </div>
        <TextArea
          label={t('descriptionLabel')}
          placeholder={t('descriptionPlaceholder')}
          value={guest.notes}
          onChange={(notes) => setGuest((g) => ({ ...g, notes }))}
          rows={2}
          maxLength={2000}
        />
      </section>

      {/* Summary, price and actions stay at the bottom of the window on wide screens while the fields above scroll. */}
      <footer className="flex flex-col gap-3 rounded-b-xl bg-primary p-4 md:px-6 lg:sticky lg:bottom-0 lg:z-10 lg:shadow-[0_-6px_12px_-8px_rgb(10_13_18_/_0.12)]">
        {edit?.needsApproval && slotChanged && <FormAlert tone="info">{t('changeHint')}</FormAlert>}
        {forAgency && !edit && <FormAlert tone="info">{t('requestHint')}</FormAlert>}
        {quoteError && <FormAlert>{quoteError}</FormAlert>}
        {error && <FormAlert>{error}</FormAlert>}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <span className="font-semibold text-primary">{t('summary')}</span>
            {quote ? (
              <span className="text-secondary tabular-nums">
                {activity?.name} · {quote.start.slice(11)}–{quote.end.slice(11)} · {quote.units} {t('perUnit')}
                {Number(people) > 0 && ` · ${t('peopleCount', { count: Number(people) })}`}
              </span>
            ) : (
              !quoteError && <span className="text-tertiary">{t('summaryEmpty')}</span>
            )}
            {showPrice && (
              <span className="text-xs text-tertiary">
                {totalTyped ? t('totalTypedHint') : perPerson ? t('totalHintPerson') : t('totalHint')}
              </span>
            )}
            {forAgency && <span className="text-tertiary">{t('priceOnConfirm')}</span>}
          </div>
          {showPrice && (
            <div className="grid grid-cols-2 gap-3 lg:w-80">
              <Input
                label={perPerson ? t('unitPricePerson') : t('unitPriceResource')}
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
                inputMode="decimal"
                value={totalTyped ? total : computedTotal}
                onChange={(value) => {
                  setTotal(value);
                  setTotalTyped(true);
                }}
              />
            </div>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button color="secondary" size="lg" href={backHref}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              size="lg"
              isLoading={busy}
              isDisabled={slotChanged && !quote && !(unsettled && !edit)}
              showTextWhileLoading
            >
              {edit
                ? edit.needsApproval && slotChanged
                  ? t('submitChangeRequest')
                  : t('save')
                : forAgency
                  ? t('submitRequest')
                  : t('submit')}
            </Button>
          </div>
        </div>
      </footer>
    </form>
  );
}
