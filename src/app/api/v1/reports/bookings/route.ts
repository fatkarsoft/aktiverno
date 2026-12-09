import { csvResponse } from '@/features/reports/csv';
import { bookingReportCsv } from '@/features/reports/report-csv';
import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { bookingReport, bookingReportSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/reports/bookings?from&to[&groupBy=day|month|activity|party|staff][&format=csv] — bookings and revenue by
 * activity day (`report:read`, or own entries with `report:read-own`). JSON `{ rows, totals, … }` or a CSV download.
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const report = await bookingReport(ctx, readQuery(request, bookingReportSchema));
  if (new URL(request.url).searchParams.get('format') !== 'csv') return json(report);
  return csvResponse(await bookingReportCsv(report), `rapor-${report.groupBy}-${report.from}_${report.to}.csv`);
});
