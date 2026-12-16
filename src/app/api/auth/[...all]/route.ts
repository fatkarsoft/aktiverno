import { toNextJsHandler } from 'better-auth/next-js';
import { readLimitedBytes } from '@/infrastructure/http/json-body';
import { auth } from '@/infrastructure/authentication/auth';
import { isAppError } from '@/shared/errors';
import { problemResponse, toProblem } from '@/shared/problem-details';
import { requestIdFrom } from '@/shared/request-id';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Auth bodies are a few fields (email, password, token); anything larger is refused before Better Auth reads it. */
const MAX_AUTH_BODY_BYTES = 16 * 1024;

/** Better Auth endpoints under /api/auth/* (sign-in, verification, password reset, session). */
export const GET = (request: Request) => toNextJsHandler(auth()).GET(request);
export const POST = async (request: Request) => {
  let body: Uint8Array;
  try {
    body = await readLimitedBytes(request, MAX_AUTH_BODY_BYTES);
  } catch (error) {
    if (!isAppError(error)) throw error;
    const requestId = requestIdFrom(request.headers);
    return problemResponse(toProblem(error, { instance: new URL(request.url).pathname, requestId }), {
      'x-request-id': requestId,
      'cache-control': 'no-store',
    });
  }
  // The same request with the body already read (and checked): the original bytes, so headers still describe it.
  const checked = new Request(request, { body, duplex: 'half' } as RequestInit);
  return toNextJsHandler(auth()).POST(checked);
};
