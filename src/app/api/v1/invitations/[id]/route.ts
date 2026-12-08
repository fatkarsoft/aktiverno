import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { cancelInvitation } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** DELETE /api/v1/invitations/{id} — cancel a pending invitation (`member:invite`). */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await cancelInvitation(ctx, idParam(params));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
