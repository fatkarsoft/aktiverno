import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminFilters } from '@/features/admin/admin-filters';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { formatLira } from '@/features/shared/money';
import { adminListSupportAccesses } from '@/modules/organizations';
import { addDays, isDate, supportListBookings } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { Button } from '@/ui/components/base/buttons/button';
import { LinkRow } from '@/features/shared/link-row';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('support'))('title') };
}

type Search = { from?: string | string[]; to?: string | string[]; q?: string | string[]; cursor?: string | string[] };
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined);

/**
 * An organization's bookings under the admin's open support access (Q-13, SPR-011-T003): read-only, every page view
 * audited on the organization. Defaults to the next 30 days; at most 92 days per view.
 */
export default async function SupportBookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const t = await getTranslations('support');
  const tb = await getTranslations('bookings');
  const ctx = await requirePlatformAdminPage();
  const query = await searchParams;
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const fromParam = one(query.from);
  const from = fromParam && isDate(fromParam) ? fromParam : today;
  const toParam = one(query.to);
  const to =
    toParam && isDate(toParam) && toParam >= from && toParam <= addDays(from, 92) ? toParam : addDays(from, 30);
  const q = one(query.q)?.trim();
  const cursor = one(query.cursor);
  const filter = { from, to, ...(q && q.length >= 2 ? { q: q.slice(0, 60) } : {}) };
  const { mine } = await adminListSupportAccesses(ctx, id).catch(() => notFound());
  const back = (
    <Link
      href={`/admin/organizations/${id}`}
      className="flex items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t('backToOrganization')}
    </Link>
  );
  if (!mine) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <section className="flex flex-col items-start gap-3 rounded-xl border border-secondary bg-primary p-6 shadow-xs">
          <p className="text-md font-semibold text-primary">{t('required')}</p>
          <p className="text-sm text-tertiary">{t('requiredHint')}</p>
        </section>
      </div>
    );
  }
  const load = (c?: string) => supportListBookings(ctx, id, { ...filter, limit: 50, ...(c ? { cursor: c } : {}) });
  const page = await load(cursor).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'VALIDATION_FAILED') return load();
    throw error;
  });
  const href = (next?: string) => {
    const search = new URLSearchParams(filter);
    if (next) search.set('cursor', next);
    return `/admin/organizations/${id}/support?${search.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('bookingsTitle')}</h1>
        <p className="text-md text-tertiary">{t('bookingsHint')}</p>
      </div>
      <AdminFilters
        fields={[
          { type: 'date', key: 'from', label: t('from') },
          { type: 'date', key: 'to', label: t('to') },
          {
            type: 'text',
            key: 'q',
            label: tb('columns.number'),
            placeholder: t('searchPlaceholder'),
            search: true,
            maxLength: 60,
          },
        ]}
      />
      {page.data.length === 0 ? (
        <p className="rounded-xl border border-secondary bg-primary px-6 py-10 text-center text-sm text-tertiary shadow-xs">
          {tb('empty')}
        </p>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-secondary bg-primary shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
              <tr>
                <th className="px-4 py-3">{tb('columns.number')}</th>
                <th className="px-4 py-3">{tb('columns.when')}</th>
                <th className="px-4 py-3">{tb('columns.activity')}</th>
                <th className="hidden px-4 py-3 md:table-cell">{tb('columns.guest')}</th>
                <th className="hidden px-4 py-3 lg:table-cell">{tb('columns.total')}</th>
                <th className="px-4 py-3">{tb('columns.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {page.data.map((b) => (
                <LinkRow key={b.id} href={`/admin/organizations/${id}/support/${b.id}`}>
                  <td className="px-4 py-3 tabular-nums">
                    <Link
                      href={`/admin/organizations/${id}/support/${b.id}`}
                      className="font-semibold text-brand-secondary hover:underline"
                    >
                      {b.number}
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-secondary tabular-nums">
                    {b.start.slice(0, 10)} {b.start.slice(11)}
                  </td>
                  <td className="px-4 py-3 font-medium text-primary">{b.activityName}</td>
                  <td className="hidden px-4 py-3 text-secondary md:table-cell">{b.leadGuestName}</td>
                  <td className="hidden px-4 py-3 whitespace-nowrap text-secondary tabular-nums lg:table-cell">
                    {b.totalMinor === null ? '—' : `${formatLira(b.totalMinor)} TL`}
                  </td>
                  <td className="px-4 py-3">
                    <BookingStatusBadge status={b.status} />
                  </td>
                </LinkRow>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {(cursor || page.nextCursor) && (
        <div className="flex justify-end gap-2">
          {cursor && (
            <Button size="sm" color="secondary" href={href()}>
              {tb('firstPage')}
            </Button>
          )}
          {page.nextCursor && (
            <Button size="sm" color="secondary" href={href(page.nextCursor)}>
              {tb('morePage')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
