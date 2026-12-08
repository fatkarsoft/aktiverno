import { json } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getMyInvitation } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/me/invitations/{id} — one invitation for the signed-in user (other addresses: 404). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getMyInvitation(ctx, idParam(params)));
});
