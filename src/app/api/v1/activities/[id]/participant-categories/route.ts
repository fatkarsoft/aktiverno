import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { participantCategoriesSchema } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';
import { editParticipantCategories } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PUT /api/v1/activities/{id}/participant-categories — replace participant categories (`activity:manage`). */
export const PUT = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(
    await editParticipantCategories(ctx, uuidParam(params), await readJson(request, participantCategoriesSchema)),
  );
});
