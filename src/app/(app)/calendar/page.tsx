import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { BookingFilters } from '@/features/bookings/booking-filters';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listActivities } from '@/modules/catalog';
import { addDays, isDate, isoWeekday, listBookingParties, listBookings } from '@/modules/reservations';
import type { BookingView } from '@/modules/reservations/contracts/views';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { Button } from '@/ui/components/base/buttons/button';
import { cx } from '@/ui/utils/cx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('calendar'))('title') };
}

const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const;
type Status = (typeof STATUSES)[number];
/** At most this many bookings per week are drawn (the list view pages through more). */
const MAX = 1000;

type Search = Record<'from' | 'activityId' | 'partyId' | 'status', string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
const dm = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;

/**
 * Booking calendar (S10, TD-015: own week grid on Untitled UI, no calendar library): Monday–Sunday columns with the
 * week's bookings by start time. Providers see their bookings (direct and agency), agencies their own. By default
 * cancelled and no-show bookings are hidden; the status filter shows one status.
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getTranslations('calendar');
  const tb = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  const isAgency = active.organization.kind === 'AGENCY';
  const query = await searchParams;
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const anchor = one(query.from) && isDate(one(query.from)!) ? one(query.from)! : today;
  const monday = addDays(anchor, 1 - isoWeekday(anchor));
  const sunday = addDays(monday, 6);
  const activityId = one(query.activityId);
  const partyId = one(query.partyId);
  const status = STATUSES.find((s) => s === one(query.status)) as Status | undefined;
  const narrow = {
    ...(activityId && isUuid(activityId) ? { activityId } : {}),
    ...(partyId && /^[A-Za-z0-9_-]{1,64}$/.test(partyId) ? { partyId } : {}),
    ...(status ? { status } : {}),
  };

  const bookings: BookingView[] = [];
  let cursor: string | undefined;
  let more = false;
  do {
    const page = await listBookings(active, {
      from: monday,
      to: sunday,
      limit: 200,
      ...narrow,
      // Hidden statuses are left out in the query, so the limit counts only what is drawn.
      ...(status ? {} : { activeOnly: 'true' as const }),
      ...(cursor ? { cursor } : {}),
    });
    bookings.push(...page.data);
    cursor = page.nextCursor ?? undefined;
    more = !!cursor && bookings.length >= MAX;
  } while (cursor && !more);
  const shown = bookings;

  const [parties, activities] = await Promise.all([
    listBookingParties(active),
    !isAgency && active.permissions.includes('activity:read')
      ? listActivities(active).then((list) => list.map((a) => ({ id: a.id, name: a.name })))
      : Promise.resolve(null),
  ]);
  const weekdays = t.raw('weekdays') as string[];
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const href = (from?: string) => {
    const search = new URLSearchParams(narrow as Record<string, string>);
    if (from) search.set('from', from);
    const s = search.toString();
    return s ? `/calendar?${s}` : '/calendar';
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
          <p className="text-md text-tertiary">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-primary">
            {t('range', { from: dm(monday), to: `${dm(sunday)}.${sunday.slice(0, 4)}` })}
          </span>
          <div className="flex gap-2">
            <Button size="sm" color="secondary" href={href(addDays(monday, -7))}>
              {t('previous')}
            </Button>
            <Button size="sm" color="secondary" href={href()}>
              {t('today')}
            </Button>
            <Button size="sm" color="secondary" href={href(addDays(monday, 7))}>
              {t('next')}
            </Button>
          </div>
        </div>
      </div>
      <BookingFilters activities={activities} parties={parties} isAgency={isAgency} showStatus />
      {more && <p className="text-sm text-warning-primary">{t('more', { count: `${MAX}+`, shown: MAX })}</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 2xl:gap-4">
        {days.map((day, i) => {
          const items = shown.filter((b) => b.start.slice(0, 10) === day);
          return (
            <section
              key={day}
              className={cx(
                'flex min-h-40 flex-col gap-2 rounded-xl border bg-primary p-2 shadow-xs md:p-3 xl:min-h-[calc(100dvh-20rem)]',
                day === today ? 'border-brand' : 'border-secondary',
              )}
            >
              <h2 className="flex items-baseline justify-between px-1 text-sm 2xl:text-md">
                <span className={cx('font-semibold', day === today ? 'text-brand-secondary' : 'text-primary')}>
                  {weekdays[i]} {dm(day)}
                </span>
                {items.length > 0 && <span className="text-xs text-tertiary">{items.length}</span>}
              </h2>
              {items.length === 0 ? (
                <p className="px-1 text-xs text-quaternary">{t('empty')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {items.map((b) => (
                    <li key={b.id}>
                      <Link
                        href={`/bookings/${b.id}`}
                        className="flex flex-col gap-1 rounded-lg border border-secondary bg-primary px-2.5 py-2 text-xs outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 2xl:text-sm"
                      >
                        <span className="font-semibold text-primary tabular-nums">
                          {b.start.slice(11)}–{b.end.slice(11)}
                        </span>
                        <span className="truncate text-secondary">{b.activityName}</span>
                        <span className="truncate text-tertiary">
                          {b.units > 0 ? tb('units', { count: b.units }) : tb('people', { count: b.participants })}
                          {' · '}
                          {isAgency ? b.providerName : (b.agencyName ?? tb('direct'))}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          <BookingStatusBadge status={b.status} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
