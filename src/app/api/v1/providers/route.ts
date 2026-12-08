import { json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { listProviders } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/providers — active service providers an agency can book from (agencies, `availability:read`, ADR-0012). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listProviders(ctx) });
});
