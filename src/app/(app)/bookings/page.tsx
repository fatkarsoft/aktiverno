import { CalendarCheck01, Plus } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { BookingFilters } from '@/features/bookings/booking-filters';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import { requireWorkspace } from '@/features/organizations/workspace';
import { formatLira } from '@/features/shared/money';
import { listActivities } from '@/modules/catalog';
import { addDays, isDate, listBookingParties, listBookings } from '@/modules/reservations';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';
import { cx } from '@/ui/utils/cx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bookings'))('title') };
}

const DAYS = 7;
/** Pending requests: everything still on hold, i.e. the whole booking horizon (matches the start page count). */
const PENDING_DAYS = 92;
const PAGE = 50;
const FILTERS = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'] as const;
type Filter = (typeof FILTERS)[number];

type Search = {
  from?: string | string[];
  status?: string | string[];
  cursor?: string | string[];
  activityId?: string | string[];
  partyId?: string | string[];
  q?: string | string[];
};
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

/**
 * Bookings (UI: randevular) starting in a week window, 50 per page (SPR-006/007). Providers see all their bookings and
 * approve agency requests from here; agencies see the bookings they made at any provider.
 * `?from=YYYY-MM-DD` moves the window, `?status=` filters, `?cursor=` pages.
 */
export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  const isAgency = active.organization.kind === 'AGENCY';
  const query = await searchParams;
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const status = FILTERS.find((f) => f === query.status) as Filter | undefined;
  // "Onay bekleyen": every request still waiting (new bookings and change requests), always from today on.
  const pendingView = status === 'PENDING';
  const from = !pendingView && typeof query.from === 'string' && isDate(query.from) ? query.from : today;
  const cursor = typeof query.cursor === 'string' && query.cursor.length <= 200 ? query.cursor : undefined;
  const to = addDays(from, (pendingView ? PENDING_DAYS : DAYS) - 1);
  const activityId = one(query.activityId);
  const partyId = one(query.partyId);
  const q = one(query.q)?.trim();
  const narrow = {
    ...(activityId && isUuid(activityId) ? { activityId } : {}),
    ...(partyId && /^[A-Za-z0-9_-]{1,64}$/.test(partyId) ? { partyId } : {}),
    ...(q && q.length >= 2 && q.length <= 60 ? { q } : {}),
  };
  const filter = { ...narrow, ...(pendingView ? { needsDecision: 'true' as const } : status ? { status } : {}) };
  const [parties, activities] = await Promise.all([
    listBookingParties(active),
    !isAgency && active.permissions.includes('activity:read')
      ? listActivities(active).then((list) => list.map((a) => ({ id: a.id, name: a.name })))
      : Promise.resolve(null),
  ]);
  const page = await listBookings(active, { from, to, limit: PAGE, ...filter, ...(cursor ? { cursor } : {}) }).catch(
    // A stale or edited cursor: show the first page instead of an error page.
    () => listBookings(active, { from, to, limit: PAGE, ...filter }),
  );
  const bookings = page.data;
  const canCreate = active.permissions.includes('booking:create');
  const href = (params: { from?: string; status?: Filter; cursor?: string }) => {
    const search = new URLSearchParams(narrow as Record<string, string>);
    if (params.from && params.from !== today) search.set('from', params.from);
    if (params.status) search.set('status', params.status);
    if (params.cursor) search.set('cursor', params.cursor);
    const s = search.toString();
    return s ? `/bookings?${s}` : '/bookings';
  };
  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
          <p className="text-md text-tertiary">{isAgency ? t('agencySubtitle') : t('subtitle')}</p>
        </div>
        {canCreate && (
          <Button size="md" href={isAgency ? '/providers' : '/bookings/new'} iconLeading={<Plus data-icon />}>
            {isAgency ? t('agencyNew') : t('new')}
          </Button>
        )}
      </div>
      <BookingFilters activities={activities} parties={parties} isAgency={isAgency} showSearch />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-secondary bg-primary p-1">
          {[undefined, ...FILTERS].map((f) => (
            <Link
              key={f ?? 'all'}
              href={href({ from, status: f })}
              className={cx(
                'rounded-md px-3 py-1.5 text-sm font-semibold',
                f === status
                  ? 'bg-brand-primary text-brand-secondary'
                  : 'text-quaternary hover:bg-primary_hover hover:text-secondary',
              )}
            >
              {t(`filters.${f ?? 'all'}`)}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-primary">{t('range', { from, to })}</span>
          <div className={cx('flex gap-2', pendingView && 'hidden')}>
            <Button size="sm" color="secondary" href={href({ from: addDays(from, -DAYS), status })}>
              {t('previous')}
            </Button>
            <Button size="sm" color="secondary" href={href({ status })}>
              {t('today')}
            </Button>
            <Button size="sm" color="secondary" href={href({ from: addDays(from, DAYS), status })}>
              {t('next')}
            </Button>
          </div>
        </div>
      </div>
      {bookings.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-secondary bg-primary px-6 py-10 text-center shadow-xs">
          <FeaturedIcon icon={CalendarCheck01} color="gray" theme="modern" size="lg" />
          <p className="text-md font-semibold text-primary">{t('empty')}</p>
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-secondary bg-primary shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
              <tr>
                <th className="px-4 py-3">{t('columns.when')}</th>
                <th className="px-4 py-3">{t('columns.activity')}</th>
                <th className="px-4 py-3">{isAgency ? t('columns.provider') : t('columns.source')}</th>
                <th className="px-4 py-3">{t('columns.guest')}</th>
                <th className="px-4 py-3">{t('columns.amount')}</th>
                <th className="px-4 py-3">{t('columns.total')}</th>
                <th className="px-4 py-3">{t('columns.status')}</th>
                <th className="px-4 py-3">{t('columns.reference')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {bookings.map((b) => (
                <tr key={b.id} className="hover:bg-primary_hover">
                  <td className="px-4 py-3 whitespace-nowrap text-secondary tabular-nums">
                    {b.start.slice(0, 10)} {b.start.slice(11)}–{b.end.slice(11)}
                  </td>
                  <td className="px-4 py-3 font-medium text-primary">{b.activityName}</td>
                  <td className="px-4 py-3 text-secondary">
                    {isAgency ? b.providerName : (b.agencyName ?? t('direct'))}
                  </td>
                  <td className="px-4 py-3 text-secondary">{b.leadGuestName}</td>
                  <td className="px-4 py-3 text-secondary">
                    {b.units > 0 ? t('units', { count: b.units }) : t('people', { count: b.participants })}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-secondary tabular-nums">
                    {formatLira(b.totalMinor)} TL
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <BookingStatusBadge status={b.status} />
                      {b.pendingChange && (
                        <Badge color="warning" size="sm">
                          {t('changeRequested')}
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    <Link href={`/bookings/${b.id}`} className="font-semibold text-brand-secondary hover:underline">
                      {b.reference}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {(cursor || page.nextCursor) && (
        <div className="flex justify-end gap-2">
          {cursor && (
            <Button size="sm" color="secondary" href={href({ from, status })}>
              {t('firstPage')}
            </Button>
          )}
          {page.nextCursor && (
            <Button size="sm" color="secondary" href={href({ from, status, cursor: page.nextCursor })}>
              {t('morePage')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
