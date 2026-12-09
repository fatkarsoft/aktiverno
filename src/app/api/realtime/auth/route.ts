import { z } from 'zod';
import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { channelSigner } from '@/infrastructure/realtime/realtime';
import { authenticate } from '@/modules/identity';
import { mayListenTo } from '@/modules/organizations';
import { AppError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const authSchema = z.object({
  socket_id: z.string().regex(/^[A-Za-z0-9.:_-]{1,100}$/),
  channel_name: z.string().regex(/^private-[A-Za-z0-9_-]{1,120}$/),
});

/**
 * POST /api/realtime/auth `{ socket_id, channel_name }` — signs a private Pubb channel subscription (ADR-0010, S9) after
 * checking the signed-in user may listen to it: their own organization's channel, or a provider's availability channel
 * (its staff, or any agency). 503 when realtime is not configured (clients fall back to polling).
 */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const signer = channelSigner();
  if (!signer) throw new AppError('SERVICE_UNAVAILABLE', 'Realtime is not configured.');
  const { socket_id, channel_name } = await readJson(request, authSchema);
  if (!(await mayListenTo(ctx, channel_name))) {
    throw new AppError('FORBIDDEN', 'You may not listen to this channel.');
  }
  return json(signer.authenticatePrivateChannel(socket_id, channel_name));
});
