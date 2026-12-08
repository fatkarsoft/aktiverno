import { CalendarCheck01, Plus } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { formatLira } from '@/features/shared/money';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';
import { requireWorkspace } from '@/features/organizations/workspace';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import { addDays, isDate, listBookings } from '@/modules/reservations';
import { Button } from '@/ui/components/base/buttons/button';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bookings'))('title') };
}

const DAYS = 7;

/** Bookings (UI: randevular) starting in a week window; `?from=YYYY-MM-DD` moves the window (SPR-006). */
export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const t = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const query = await searchParams;
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const from = typeof query.from === 'string' && isDate(query.from) ? query.from : today;
  const to = addDays(from, DAYS - 1);
  const bookings = await listBookings(active, { from, to });
  const canCreate = active.permissions.includes('booking:create');
  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
          <p className="text-md text-tertiary">{t('subtitle')}</p>
        </div>
        {canCreate && (
          <Button size="md" href="/bookings/new" iconLeading={<Plus data-icon />}>
            {t('new')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-primary">{t('range', { from, to })}</span>
        <div className="flex gap-2">
          <Button size="sm" color="secondary" href={`/bookings?from=${addDays(from, -DAYS)}`}>
            {t('previous')}
          </Button>
          <Button size="sm" color="secondary" href="/bookings">
            {t('today')}
          </Button>
          <Button size="sm" color="secondary" href={`/bookings?from=${addDays(from, DAYS)}`}>
            {t('next')}
          </Button>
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
                  <td className="px-4 py-3 text-secondary">{b.leadGuestName}</td>
                  <td className="px-4 py-3 text-secondary">
                    {b.units > 0 ? t('units', { count: b.units }) : t('people', { count: b.participants })}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-secondary tabular-nums">
                    {formatLira(b.totalMinor)} TL
                  </td>
                  <td className="px-4 py-3">
                    <BookingStatusBadge status={b.status} />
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
    </div>
  );
}
