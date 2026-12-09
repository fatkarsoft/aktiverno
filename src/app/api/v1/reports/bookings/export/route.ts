import { csvResponse } from '@/features/reports/csv';
import { bookingListCsv } from '@/features/reports/report-csv';
import { readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { bookingExportSchema, exportBookings } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/reports/bookings/export?from&to — every booking of the period (activity day) as a CSV download
 * (`report:read`, or own entries with `report:read-own`; at most 20 000 rows; the export is audited).
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const query = readQuery(request, bookingExportSchema);
  const { kind, rows } = await exportBookings(ctx, query);
  return csvResponse(await bookingListCsv(rows, kind === 'AGENCY'), `randevular-${query.from}_${query.to}.csv`);
});
