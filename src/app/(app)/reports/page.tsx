import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { requireWorkspace } from '@/features/organizations/workspace';
import { ReportControls, type Preset } from '@/features/reports/report-controls';
import { OccupancyView, SalesReport } from '@/features/reports/report-views';
import {
  addDays,
  bookingReport,
  isDate,
  OCCUPANCY_MAX_DAYS,
  occupancyReport,
  REPORT_GROUPS,
  REPORT_MAX_DAYS,
} from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('reports'))('title') };
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

const lastDayOfMonth = (month: string) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};

/**
 * Raporlar (S12, FR-RPT): bookings and revenue by activity day with breakdowns, occupancy (providers) and CSV
 * downloads. `report:read` sees the organization, `report:read-own` only own entries; the API checks again.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getTranslations('reports');
  const { active } = await requireWorkspace();
  const canAll = active.permissions.includes('report:read');
  if (!canAll && !active.permissions.includes('report:read-own')) notFound();
  const isProvider = active.organization.kind === 'PROVIDER';
  const query = await searchParams;
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const month = today.slice(0, 7);
  const lastMonthStart = addDays(`${month}-01`, -1).slice(0, 7);
  const presets: Preset[] = [
    { key: 'last7', from: addDays(today, -6), to: today },
    { key: 'thisMonth', from: `${month}-01`, to: lastDayOfMonth(month) },
    { key: 'lastMonth', from: `${lastMonthStart}-01`, to: lastDayOfMonth(lastMonthStart) },
    { key: 'next30', from: today, to: addDays(today, 29) },
    { key: 'thisYear', from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` },
  ];
  const showOccupancy = isProvider && canAll;
  const tab = one(query.tab) === 'occupancy' && showOccupancy ? 'occupancy' : 'sales';
  const maxDays = tab === 'occupancy' ? OCCUPANCY_MAX_DAYS : REPORT_MAX_DAYS;
  const qFrom = one(query.from);
  const qTo = one(query.to);
  const from = qFrom && isDate(qFrom) ? qFrom : presets[1]!.from;
  let to = qTo && isDate(qTo) && qTo >= from ? qTo : from === presets[1]!.from ? presets[1]!.to : from;
  const clipped = to > addDays(from, maxDays - 1);
  if (clipped) to = addDays(from, maxDays - 1);
  // "Who entered" only makes sense when the caller sees more than their own entries.
  const salesGroups = REPORT_GROUPS.filter((g) => g !== 'staff' || canAll);
  const groupParam = one(query.groupBy);
  const groupBy =
    tab === 'occupancy'
      ? groupParam === 'activity'
        ? 'activity'
        : 'day'
      : (salesGroups.find((g) => g === groupParam) ?? (to > addDays(from, 62) ? 'month' : 'day'));
  const groupLabel = (g: string) =>
    g === 'party' ? t(isProvider ? 'groups.partyProvider' : 'groups.partyAgency') : t(`groups.${g as 'day'}`);
  const range = `from=${from}&to=${to}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{canAll ? t('subtitle') : `${t('subtitle')} ${t('ownOnly')}`}</p>
      </div>
      <ReportControls
        tab={tab}
        tabs={[
          { key: 'sales', label: t('tabs.sales') },
          ...(showOccupancy ? [{ key: 'occupancy', label: t('tabs.occupancy') }] : []),
        ]}
        from={from}
        to={to}
        presets={presets}
        groupBy={groupBy}
        groups={(tab === 'occupancy' ? (['day', 'activity'] as const) : salesGroups).map((g) => ({
          value: g,
          label: groupLabel(g),
        }))}
      />
      {clipped && <p className="text-sm text-warning-primary">{t('rangeTooLong', { days: maxDays })}</p>}
      {tab === 'occupancy' ? (
        <OccupancyView report={await occupancyReport(active, { from, to, groupBy: groupBy as 'day' | 'activity' })} />
      ) : (
        <>
          <SalesReport report={await bookingReport(active, { from, to, groupBy: groupBy as 'day' })} />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-tertiary">{t('downloadHint')}</p>
            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/v1/reports/bookings?${range}&groupBy=${groupBy}&format=csv`}
                download
                className="rounded-lg px-3 py-2 text-sm font-semibold text-secondary shadow-xs ring-1 ring-primary ring-inset hover:bg-primary_hover"
              >
                {t('downloadTable')}
              </a>
              <a
                href={`/api/v1/reports/bookings/export?${range}`}
                download
                className="rounded-lg px-3 py-2 text-sm font-semibold text-secondary shadow-xs ring-1 ring-primary ring-inset hover:bg-primary_hover"
              >
                {t('downloadList')}
              </a>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
