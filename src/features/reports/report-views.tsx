import { BankNote01, CalendarCheck01, Users01, XCircle } from '@untitledui/icons';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Kpi, Panel } from '@/features/dashboard/dashboard-parts';
import { formatLira } from '@/features/shared/money';
import type { BookingReport, OccupancyReport, ReportRow } from '@/modules/reservations/contracts/views';
import { cx } from '@/ui/utils/cx';

/**
 * Report screens (S12): KPI cards, a revenue chart (stacked realized + expected per day/month, horizontal bars for
 * rankings) and the table it is drawn from. Two series of one hue, a legend, and a hover title on every bar; the
 * table is the accessible view of the same numbers.
 */

const total = (r: { confirmedMinor: number; completedMinor: number }) => r.confirmedMinor + r.completedMinor;

export async function SalesReport({ report }: { report: BookingReport }) {
  const t = await getTranslations('reports');
  const fmt = await getFormatter();
  const tl = (minor: number) => `${formatLira(minor)} TL`;
  const label = (r: ReportRow) =>
    r.key === 'direct'
      ? t('direct')
      : r.key === 'agency'
        ? t('agencyEntries')
        : report.groupBy === 'day'
          ? fmt.dateTime(new Date(`${r.key}T12:00:00Z`), {
              day: 'numeric',
              month: 'short',
              weekday: 'short',
              timeZone: 'UTC',
            })
          : report.groupBy === 'month'
            ? fmt.dateTime(new Date(`${r.key}-01T12:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' })
            : r.label;
  const x = report.totals;
  const timeSeries = report.groupBy === 'day' || report.groupBy === 'month';
  const empty = x.confirmedCount + x.completedCount + x.pendingCount + x.cancelledCount + x.noShowCount === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-6">
        <Kpi
          icon={BankNote01}
          label={t('kpi.expected')}
          value={tl(x.confirmedMinor)}
          hint={t('kpi.expectedHint', { count: x.confirmedCount })}
        />
        <Kpi
          icon={CalendarCheck01}
          label={t('kpi.realized')}
          value={tl(x.completedMinor)}
          hint={t('kpi.realizedHint', { count: x.completedCount })}
        />
        <Kpi
          icon={Users01}
          label={t('kpi.people')}
          value={x.people}
          hint={x.units > 0 ? `${t('kpi.peopleHint')} · ${t('kpi.units', { count: x.units })}` : t('kpi.peopleHint')}
        />
        <Kpi
          icon={XCircle}
          label={t('kpi.other')}
          value={x.pendingCount + x.cancelledCount + x.noShowCount}
          hint={t('kpi.otherHint', { pending: x.pendingCount, cancelled: x.cancelledCount, noShow: x.noShowCount })}
        />
      </div>

      {empty ? (
        <p className="rounded-xl border border-secondary bg-primary px-6 py-10 text-center text-sm text-tertiary shadow-xs">
          {t('empty')}
        </p>
      ) : (
        <>
          <Panel title={t('chartTitle')} action={<Legend />}>
            {timeSeries ? (
              <ColumnChart rows={report.rows} format={tl} groupBy={report.groupBy} />
            ) : (
              <BarList rows={report.rows} format={tl} label={label} />
            )}
          </Panel>
          <section className="overflow-x-auto rounded-xl border border-secondary bg-primary shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
                <tr>
                  <th className="px-4 py-3">
                    {report.groupBy === 'party'
                      ? t(report.kind === 'AGENCY' ? 'groups.partyAgency' : 'groups.partyProvider')
                      : t(`groups.${report.groupBy}`)}
                  </th>
                  <th className="px-4 py-3 text-right">{t('table.count')}</th>
                  <th className="px-4 py-3 text-right">{t('table.expected')}</th>
                  <th className="px-4 py-3 text-right">{t('table.realized')}</th>
                  <th className="px-4 py-3 text-right">{t('table.total')}</th>
                  <th className="hidden px-4 py-3 text-right md:table-cell">{t('table.people')}</th>
                  <th className="hidden px-4 py-3 text-right lg:table-cell">{t('table.others')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary">
                {report.rows
                  .filter(
                    (r) =>
                      !timeSeries ||
                      r.confirmedCount + r.completedCount + r.pendingCount + r.cancelledCount + r.noShowCount > 0,
                  )
                  .map((r) => (
                    <tr key={r.key} className="hover:bg-primary_hover">
                      <td className="px-4 py-3 font-medium whitespace-nowrap text-primary">{label(r)}</td>
                      <td className="px-4 py-3 text-right text-secondary tabular-nums">
                        {r.confirmedCount + r.completedCount}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-secondary tabular-nums">
                        {tl(r.confirmedMinor)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-secondary tabular-nums">
                        {tl(r.completedMinor)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-primary tabular-nums">
                        {tl(total(r))}
                      </td>
                      <td className="hidden px-4 py-3 text-right text-secondary tabular-nums md:table-cell">
                        {r.people}
                      </td>
                      <td className="hidden px-4 py-3 text-right text-tertiary tabular-nums lg:table-cell">
                        {r.pendingCount} / {r.cancelledCount} / {r.noShowCount}
                      </td>
                    </tr>
                  ))}
              </tbody>
              <tfoot className="border-t border-secondary bg-secondary_subtle font-semibold text-primary">
                <tr>
                  <td className="px-4 py-3">{t('table.totalRow')}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{x.confirmedCount + x.completedCount}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{tl(x.confirmedMinor)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{tl(x.completedMinor)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{tl(total(x))}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums md:table-cell">{x.people}</td>
                  <td className="hidden px-4 py-3 text-right tabular-nums lg:table-cell">
                    {x.pendingCount} / {x.cancelledCount} / {x.noShowCount}
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

async function Legend() {
  const t = await getTranslations('reports');
  return (
    <div className="flex items-center gap-4 text-sm text-tertiary">
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-utility-brand-600" aria-hidden="true" />
        {t('legendRealized')}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-utility-brand-300" aria-hidden="true" />
        {t('legendExpected')}
      </span>
    </div>
  );
}

/** Stacked columns per day or month: realized at the base, expected on top; a scrollable strip for long periods. */
async function ColumnChart({
  rows,
  format,
  groupBy,
}: {
  rows: ReportRow[];
  format: (minor: number) => string;
  groupBy: string;
}) {
  const t = await getTranslations('reports');
  const fmt = await getFormatter();
  const max = Math.max(1, ...rows.map(total));
  const tick = (key: string) =>
    groupBy === 'month'
      ? fmt.dateTime(new Date(`${key}-01T12:00:00Z`), { month: 'short', year: '2-digit', timeZone: 'UTC' })
      : fmt.dateTime(new Date(`${key}T12:00:00Z`), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  // Thin out labels so at most ~12 show; the hover title carries every value.
  const every = Math.max(1, Math.ceil(rows.length / 12));
  return (
    <div className="overflow-x-auto">
      <div
        className="flex h-56 min-w-full items-end gap-0.5 border-b border-secondary md:h-64"
        style={{ minWidth: `${rows.length * 14}px` }}
      >
        {rows.map((r) => {
          const realized = (r.completedMinor / max) * 100;
          const expected = (r.confirmedMinor / max) * 100;
          return (
            <div
              key={r.key}
              className="group flex h-full min-w-2 flex-1 flex-col justify-end"
              title={`${r.label} · ${t('legendRealized')}: ${format(r.completedMinor)} · ${t('legendExpected')}: ${format(r.confirmedMinor)}`}
            >
              {expected > 0 && (
                <div
                  className={cx(
                    'w-full rounded-t bg-utility-brand-300 group-hover:opacity-80',
                    realized > 0 && 'mb-0.5',
                  )}
                  style={{ height: `${expected}%` }}
                />
              )}
              {realized > 0 && (
                <div
                  className={cx('w-full bg-utility-brand-600 group-hover:opacity-80', expected === 0 && 'rounded-t')}
                  style={{ height: `${realized}%` }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex gap-0.5 pt-2" style={{ minWidth: `${rows.length * 14}px` }}>
        {rows.map((r, i) => (
          <span key={r.key} className="min-w-2 flex-1 overflow-visible text-xs whitespace-nowrap text-quaternary">
            {i % every === 0 ? tick(r.key) : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Horizontal bars for rankings (activity, party, staff): realized then expected, value at the end. */
function BarList({
  rows,
  format,
  label,
}: {
  rows: ReportRow[];
  format: (minor: number) => string;
  label: (r: ReportRow) => string;
}) {
  const max = Math.max(1, ...rows.map(total));
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li
          key={r.key}
          className="grid gap-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem] sm:items-center sm:gap-4"
        >
          <span className="truncate text-sm font-medium text-primary">{label(r)}</span>
          <div className="flex h-3 gap-0.5" title={`${label(r)}: ${format(total(r))}`}>
            {r.completedMinor > 0 && (
              <div className="rounded-l bg-utility-brand-600" style={{ width: `${(r.completedMinor / max) * 100}%` }} />
            )}
            {r.confirmedMinor > 0 && (
              <div
                className={cx('bg-utility-brand-300', 'rounded-r', r.completedMinor === 0 && 'rounded-l')}
                style={{ width: `${(r.confirmedMinor / max) * 100}%` }}
              />
            )}
          </div>
          <span className="text-sm font-semibold text-secondary tabular-nums sm:text-right">{format(total(r))}</span>
        </li>
      ))}
    </ul>
  );
}

export async function OccupancyView({ report }: { report: OccupancyReport }) {
  const t = await getTranslations('reports.occupancy');
  const tr = await getTranslations('reports');
  const fmt = await getFormatter();
  const pct = (rate: number | null) => (rate === null ? '—' : `%${Math.round(rate * 100)}`);
  const dayLabel = (d: string) =>
    fmt.dateTime(new Date(`${d}T12:00:00Z`), { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
  const slots = report.groupBy === 'day' ? report.slots.filter((s) => s.sessions > 0) : report.slots;
  return (
    <div className="flex flex-col gap-6">
      <Panel
        title={t('slotsTitle')}
        action={<span className="text-md font-semibold text-primary">{pct(report.slotTotals.rate)}</span>}
      >
        <p className="-mt-3 text-sm text-tertiary">{t('slotsHint')}</p>
        {slots.length === 0 ? (
          <p className="text-sm text-tertiary">{tr('empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-secondary">
            {slots.map((s) => (
              <li
                key={s.key}
                className="grid gap-2 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_10rem] sm:items-center sm:gap-4"
              >
                <span className="truncate text-sm font-medium text-primary">
                  {report.groupBy === 'day' ? dayLabel(s.key) : s.label}
                </span>
                <div className="h-2.5 overflow-hidden rounded-full bg-quaternary" title={pct(s.rate)}>
                  {s.rate !== null && (
                    <div
                      className="h-full rounded-full bg-utility-brand-600"
                      style={{ width: `${Math.round(s.rate * 100)}%` }}
                    />
                  )}
                </div>
                <span className="text-sm text-secondary tabular-nums sm:text-right">
                  {s.rate === null
                    ? t('noCapacity')
                    : t('slotValue', { rate: pct(s.rate), booked: s.bookedCapped, capacity: s.capacity })}
                  <span className="block text-xs text-tertiary">{t('slotSessions', { count: s.sessions })}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={t('poolsTitle')}>
        <p className="-mt-3 text-sm text-tertiary">{t('poolsHint')}</p>
        {report.pools.length === 0 ? (
          <p className="text-sm text-tertiary">{t('noPools')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-secondary text-xs font-medium text-tertiary">
                <tr>
                  <th className="py-3 pr-4">{t('pool')}</th>
                  <th className="px-4 py-3 text-right">{t('quantity')}</th>
                  <th className="px-4 py-3 text-right">{t('usedDays')}</th>
                  <th className="px-4 py-3">{t('peak')}</th>
                  <th className="px-4 py-3 text-right">{t('averagePeak')}</th>
                  <th className="py-3 pl-4 text-right">{t('hours')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary">
                {report.pools.map((p) => (
                  <tr key={p.poolId}>
                    <td className="py-3 pr-4 font-medium text-primary">{p.name}</td>
                    <td className="px-4 py-3 text-right text-secondary tabular-nums">{p.quantity}</td>
                    <td className="px-4 py-3 text-right text-secondary tabular-nums">{p.usedDays}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-secondary">
                      {p.peakDay
                        ? t('peakValue', { peak: p.peak, quantity: p.quantity, day: dayLabel(p.peakDay) })
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-secondary tabular-nums">{pct(p.averagePeakRate)}</td>
                    <td className="py-3 pl-4 text-right whitespace-nowrap text-secondary tabular-nums">
                      {t('hoursValue', { hours: fmt.number(p.resourceHours, { maximumFractionDigits: 1 }) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
