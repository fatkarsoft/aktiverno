import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { rejectionSchema, rejectBookingChange } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/bookings/{id}/change/reject `{ reason }` — the booking stays as it was (`booking:cancel`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { reason, expectedVersion } = await readJson(request, rejectionSchema);
  return json(await rejectBookingChange(ctx, uuidParam(params), reason, expectedVersion));
});
