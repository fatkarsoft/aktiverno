import { json, readQuery } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { bookingListSchema, supportListBookings } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET …/support/bookings?from&to[…] — the organization's bookings under an open support access (read is audited). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await supportListBookings(ctx, uuidParam(params), readQuery(request, bookingListSchema)));
});
