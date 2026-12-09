import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { occupancyReport, occupancyReportSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/reports/occupancy?from&to[&groupBy=day|activity] — time-slot occupancy and resource pool usage of a
 * provider (`report:read`; at most 92 days).
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await occupancyReport(ctx, readQuery(request, occupancyReportSchema)));
});
