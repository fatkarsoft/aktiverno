'use client';

import { SearchLg } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { RentalAvailability } from '@/modules/reservations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { TIME_ZONE } from '@/shared/locale';

/** `YYYY-MM-DD` in a time zone, `days` from today. */
const dateIn = (timeZone: string, days: number) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date(Date.now() + days * 86_400_000));
const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Availability check for a rental activity: what can be rented between two times of a day (SPR-005-T002). */
export function RentalCheck({ activityId, unit }: { activityId: string; unit: 'PARTICIPANT' | 'RESOURCE' }) {
  const t = useTranslations('activities.availability');
  const [date, setDate] = useState(() => dateIn(TIME_ZONE, 1));
  const [start, setStart] = useState('13:00');
  const [end, setEnd] = useState('14:00');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RentalAvailability | null>(null);
  const [error, setError] = useState(false);
  // Only the latest request may show its answer; editing the range clears an earlier answer.
  const latest = useRef(0);
  const edit = (setter: (value: string) => void) => (value: string) => {
    latest.current++;
    setResult(null);
    setError(false);
    setBusy(false);
    setter(value);
  };

  const check = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const request = ++latest.current;
    setBusy(true);
    setError(false);
    setResult(null);
    try {
      // An end of 00:00 means midnight at the end of the day (opening ranges may close at 24:00).
      const endDate = end === '00:00' ? nextDay(date) : date;
      const query = new URLSearchParams({ start: `${date}T${start}`, end: `${endDate}T${end}` });
      const response = await apiRequest<RentalAvailability>(
        `/api/v1/activities/${activityId}/availability/rental?${query.toString()}`,
        { method: 'GET' },
      );
      if (request !== latest.current) return;
      if (response.ok) setResult(response.data);
      else setError(true);
    } catch {
      if (request === latest.current) setError(true);
    } finally {
      if (request === latest.current) setBusy(false);
    }
  };

  const amount = (count: number | null) =>
    count === null ? t('unlimited') : t(unit === 'PARTICIPANT' ? 'freePeople' : 'freeUnits', { count });

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-md font-semibold text-primary">{t('title')}</h2>
        <p className="text-sm text-tertiary">{t('hint')}</p>
      </div>
      <form onSubmit={(e) => void check(e)} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Input label={t('date')} type="date" value={date} onChange={edit(setDate)} isRequired hideRequiredIndicator />
        <Input
          label={t('start')}
          type="time"
          value={start}
          onChange={edit(setStart)}
          isRequired
          hideRequiredIndicator
        />
        <Input label={t('end')} type="time" value={end} onChange={edit(setEnd)} isRequired hideRequiredIndicator />
        <Button type="submit" size="md" color="secondary" iconLeading={SearchLg} isLoading={busy} showTextWhileLoading>
          {t('check')}
        </Button>
      </form>
      {error && <FormAlert>{t('error')}</FormAlert>}
      {result &&
        (result.bookable ? (
          <div className="rounded-lg bg-success-primary px-4 py-3 text-sm font-medium text-success-primary">
            {amount(result.remaining)}
          </div>
        ) : (
          <div className="flex flex-col gap-1 rounded-lg border border-secondary bg-secondary_subtle px-4 py-3 text-sm">
            <span className="font-medium text-primary">
              {result.reasons.includes('FULL') ? t('full') : `${t('notBookable')} ${amount(result.remaining)}`}
            </span>
            {result.reasons
              .filter((r) => r !== 'FULL')
              .map((reason) => (
                <span key={reason} className="text-tertiary">
                  · {t(`reasons.${reason}`)}
                </span>
              ))}
          </div>
        ))}
    </section>
  );
}
