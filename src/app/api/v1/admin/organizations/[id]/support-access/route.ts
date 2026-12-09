import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import {
  adminEndSupportAccess,
  adminListSupportAccesses,
  adminStartSupportAccess,
  startSupportAccessSchema,
} from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET …/support-access — the caller's open access (`mine`) and the latest accesses by any admin (platform admin). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminListSupportAccesses(ctx, uuidParam(params)));
});

/** POST …/support-access — `{ reason, minutes: 30|60|120 }`: open a read-only, audited support access (Q-13). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, startSupportAccessSchema);
  return json(await adminStartSupportAccess(ctx, uuidParam(params), input), { status: 201 });
});

/** DELETE …/support-access — end the caller's open support access early. */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await adminEndSupportAccess(ctx, uuidParam(params));
  return new Response(null, { status: 204 });
});
