import { authenticate } from '@/modules/identity';
import { route } from '@/infrastructure/http/route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/me — the signed-in user. Memberships and the active organization follow in Sprint 3. */
export const GET = route(async (request, { requestId }) => {
  const { user } = await authenticate(request, { requestId });
  return Response.json({ user }, { headers: { 'cache-control': 'no-store' } });
});
