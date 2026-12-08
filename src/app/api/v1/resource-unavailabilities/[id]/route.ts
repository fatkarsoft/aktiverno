import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { deleteUnavailability } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** DELETE /api/v1/resource-unavailabilities/{id} (`resource-unavailability:manage`). */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await deleteUnavailability(ctx, uuidParam(params));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
