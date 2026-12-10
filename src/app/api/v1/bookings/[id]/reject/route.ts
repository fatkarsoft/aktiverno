import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { rejectionSchema, rejectBooking } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/bookings/{id}/reject `{ reason }` — the provider turns down a pending booking (`booking:cancel`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { reason, expectedVersion } = await readJson(request, rejectionSchema);
  return json(await rejectBooking(ctx, uuidParam(params), reason, expectedVersion));
});
