import { createTranslator } from 'next-intl';
import messages from '@/i18n/messages/tr.json';
import type { BookingReport, ExportRow } from '@/modules/reservations/contracts/views';
import { csvAmount, toCsv } from './csv';

/**
 * CSV bodies of the reports (S12-T003), with Turkish headers from the message catalog. `createTranslator` works in
 * route handlers and tests alike (no request scope needed; the platform is Turkish-only, ADR-0012).
 */
const translator = (namespace: 'reports' | 'bookings.status') =>
  createTranslator({ locale: 'tr', messages, namespace });

export async function bookingReportCsv(report: BookingReport): Promise<string> {
  const isAgency = report.kind === 'AGENCY';
  const t = translator('reports');
  const label = (key: string, fallback: string) =>
    key === 'direct' ? t('direct') : key === 'agency' ? t('agencyEntries') : fallback;
  const groupHeader =
    report.groupBy === 'party'
      ? t(isAgency ? 'groups.partyAgency' : 'groups.partyProvider')
      : t(`groups.${report.groupBy}`);
  const header = [
    groupHeader,
    t('csv.confirmedCount'),
    t('csv.expected'),
    t('csv.completedCount'),
    t('csv.realized'),
    t('csv.total'),
    t('csv.people'),
    t('csv.units'),
    t('csv.pending'),
    t('csv.cancelled'),
    t('csv.noShow'),
  ];
  const line = (name: string, r: BookingReport['totals']) => [
    name,
    r.confirmedCount,
    csvAmount(r.confirmedMinor),
    r.completedCount,
    csvAmount(r.completedMinor),
    csvAmount(r.confirmedMinor + r.completedMinor),
    r.people,
    r.units,
    r.pendingCount,
    r.cancelledCount,
    r.noShowCount,
  ];
  return toCsv(header, [
    ...report.rows.map((r) => line(label(r.key, r.label), r)),
    line(t('csv.totalRow'), report.totals),
  ]);
}

export async function bookingListCsv(rows: ExportRow[], isAgency: boolean): Promise<string> {
  const t = translator('reports');
  const tStatus = translator('bookings.status');
  const header = [
    t('csv.reference'),
    t('csv.date'),
    t('csv.start'),
    t('csv.end'),
    t('csv.activity'),
    isAgency ? t('groups.partyAgency') : t('groups.partyProvider'),
    t('csv.guest'),
    t('csv.people'),
    t('csv.units'),
    t('csv.amount'),
    t('csv.status'),
    t('csv.enteredBy'),
    t('csv.createdAt'),
  ];
  return toCsv(
    header,
    rows.map((r) => [
      r.reference,
      r.start.slice(0, 10),
      // Full date and time on both ends: rentals and late sessions can end on a later day.
      r.start.replace('T', ' '),
      r.end.replace('T', ' '),
      r.activityName,
      r.partyName ?? (isAgency ? '' : t('direct')),
      r.leadGuestName,
      r.participants,
      r.units,
      r.totalMinor === null ? '' : csvAmount(r.totalMinor),
      tStatus(r.status),
      r.enteredBy ?? (isAgency ? '' : t('agencyEntries')),
      r.createdAt.replace('T', ' '),
    ]),
  );
}
