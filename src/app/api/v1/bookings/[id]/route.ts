import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getBooking, modifyBooking, modifyBookingSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/bookings/{id} (`booking:read`). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getBooking(ctx, uuidParam(params)));
});

/**
 * PATCH /api/v1/bookings/{id} — modify (`booking:update`, S8): guest details; a new time/amounts (send the slot fields
 * together) applied at once, or for an agency's confirmed booking filed as a change request for the provider.
 * Optional `expectedVersion` → 412 VERSION_MISMATCH if the booking changed meanwhile.
 */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await modifyBooking(ctx, uuidParam(params), await readJson(request, modifyBookingSchema)));
});
