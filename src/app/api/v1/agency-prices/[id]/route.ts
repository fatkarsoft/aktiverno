import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { deleteAgencyPrice } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** DELETE /api/v1/agency-prices/{id} (`pricing:manage`). */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await deleteAgencyPrice(ctx, uuidParam(params));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
