import { json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getAttention } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/bookings/attention — the top bar bell (`booking:read`): providers get requests waiting for their decision,
 * agencies their requests waiting for providers. `{ count, items }`.
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getAttention(ctx));
});
