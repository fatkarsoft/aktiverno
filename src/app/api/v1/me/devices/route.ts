import { readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate, registerPushDevice, registerPushDeviceSchema, unregisterPushDevices } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const noContent = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

/** POST /api/v1/me/devices — register this phone for push notifications (bound to the current session). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  await registerPushDevice(ctx, await readJson(request, registerPushDeviceSchema));
  return noContent();
});

/** DELETE /api/v1/me/devices — stop push to this phone (current session); signing out does the same. */
export const DELETE = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  await unregisterPushDevices(ctx);
  return noContent();
});
