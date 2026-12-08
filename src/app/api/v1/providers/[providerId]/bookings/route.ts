import { json, readJson } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { agencyBookingSchema, createAgencyBooking } from '@/modules/reservations';
import { AppError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/v1/providers/{providerId}/bookings — an agency's booking request: PENDING, capacity held 24 h or until the
 * cut-off (`booking:create`, agencies). Optional `Idempotency-Key` (≤ 100 chars): a retry returns the same booking.
 */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const key = request.headers.get('idempotency-key')?.trim() || undefined;
  if (key && key.length > 100) throw new AppError('VALIDATION_FAILED', 'Idempotency-Key is too long.');
  const { booking, replayed } = await createAgencyBooking(
    ctx,
    idParam(params, 'providerId'),
    await readJson(request, agencyBookingSchema),
    key,
  );
  return json(booking, { status: replayed ? 200 : 201 });
});
