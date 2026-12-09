import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { FC, ReactNode } from 'react';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import type { BookingView, DayCount, SessionToday } from '@/modules/reservations/contracts/views';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';
import { cx } from '@/ui/utils/cx';

/**
 * Building blocks of the start pages (S10; enlarged for wide screens on owner request 2026-12-09): plain server
 * components on Untitled UI tokens.
 */
export function Kpi({
  label,
  value,
  hint,
  action,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  action?: ReactNode;
  icon?: FC<{ className?: string }>;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-secondary bg-primary p-5 shadow-xs md:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-md font-medium text-tertiary">{label}</h2>
        {icon && <FeaturedIcon icon={icon} color="brand" theme="light" size="md" />}
      </div>
      <p className="text-display-sm font-semibold text-primary tabular-nums">{value}</p>
      {hint && <p className="text-sm text-tertiary">{hint}</p>}
      {action}
    </section>
  );
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex h-full flex-col gap-5 rounded-xl border border-secondary bg-primary p-5 shadow-xs md:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-primary">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export async function SessionsToday({ sessions }: { sessions: SessionToday[] }) {
  const t = await getTranslations('app.home');
  if (sessions.length === 0) return <p className="text-md text-tertiary">{t('sessionsEmpty')}</p>;
  return (
    <ul className="flex flex-col divide-y divide-secondary">
      {sessions.map((s) => {
        const ratio = s.capacity ? Math.min(1, s.booked / s.capacity) : 0;
        return (
          <li key={s.id} className="flex flex-col gap-2.5 py-4 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-3 text-md">
              <span className="font-medium text-primary">
                <span className="tabular-nums">{s.start.slice(11)}</span> · {s.activityName}
              </span>
              <span className="text-tertiary tabular-nums">
                {s.status === 'CLOSED'
                  ? t('closed')
                  : s.capacity
                    ? t('occupancy', { booked: s.booked, capacity: s.capacity })
                    : t('noCapacity', { booked: s.booked })}
              </span>
            </div>
            {s.capacity !== null && (
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-quaternary"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={s.capacity}
                aria-valuenow={s.booked}
                aria-label={s.activityName}
              >
                <div
                  className={cx('h-full rounded-full', ratio >= 1 ? 'bg-error-solid' : 'bg-brand-solid')}
                  style={{ width: `${Math.round(ratio * 100)}%` }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export async function BookingRows({
  bookings,
  isAgency,
  empty,
}: {
  bookings: BookingView[];
  isAgency: boolean;
  empty: string;
}) {
  const tb = await getTranslations('bookings');
  if (bookings.length === 0) return <p className="text-md text-tertiary">{empty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-secondary">
      {bookings.map((b) => (
        <li key={b.id} className="py-4 first:pt-0 last:pb-0">
          <Link
            href={`/bookings/${b.id}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md outline-focus-ring focus-visible:outline-2"
          >
            <span className="flex flex-col gap-0.5">
              <span className="text-md font-medium text-primary">
                <span className="tabular-nums">
                  {b.start.slice(5, 10).split('-').reverse().join('.')} {b.start.slice(11)}
                </span>{' '}
                · {b.activityName}
              </span>
              <span className="text-sm text-tertiary">
                {b.units > 0 ? tb('units', { count: b.units }) : tb('people', { count: b.participants })} ·{' '}
                {isAgency ? b.providerName : (b.agencyName ?? tb('direct'))} · {b.reference}
              </span>
            </span>
            <BookingStatusBadge status={b.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export async function WeekStrip({ week, today }: { week: DayCount[]; today: string }) {
  const t = await getTranslations('app.home');
  const weekdays = (await getTranslations('calendar')).raw('weekdays') as string[];
  const max = Math.max(1, ...week.map((d) => d.bookings));
  return (
    <ol className="grid grid-cols-7 gap-2 md:gap-3">
      {week.map((d) => {
        const weekday = weekdays[(new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7];
        return (
          <li key={d.date}>
            <Link
              href={`/calendar?from=${d.date}`}
              className={cx(
                'flex h-full flex-col items-center gap-1.5 rounded-lg border p-2 text-center text-xs outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 md:p-3 md:text-sm',
                d.date === today ? 'border-brand' : 'border-secondary',
              )}
              aria-label={`${d.date}: ${t('weekBookings', { count: d.bookings })}`}
            >
              <span className="font-medium text-secondary">{weekday}</span>
              <span className="text-tertiary">
                {d.date.slice(8, 10)}.{d.date.slice(5, 7)}
              </span>
              <span className="flex h-16 w-3 items-end overflow-hidden rounded-full bg-quaternary md:h-24 md:w-4">
                <span
                  className="w-full rounded-full bg-brand-solid"
                  style={{ height: `${(d.bookings / max) * 100}%` }}
                />
              </span>
              <span className="text-md font-semibold text-primary tabular-nums md:text-lg">{d.bookings}</span>
              <span className="hidden text-tertiary tabular-nums sm:inline">
                {t('weekPeople', { count: d.people })}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
