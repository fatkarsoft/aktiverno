import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { listOwnSupportAccesses, supportAccessListSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/organization/support-accesses?[cursor][&limit] — who from Aktiverno opened support access, when and why (`audit:read`). `{ data, nextCursor }`, newest first. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await listOwnSupportAccesses(ctx, readQuery(request, supportAccessListSchema)));
});
