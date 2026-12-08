import { json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { listMemberships } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/organizations — organizations the user belongs to. Created by the platform admin (ADR-0012). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listMemberships(ctx.user.id) });
});
