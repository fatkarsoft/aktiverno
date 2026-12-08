import { logger } from '@/infrastructure/logging/logger';
import { isAppError } from '@/shared/errors';
import { problemResponse, toProblem } from '@/shared/problem-details';
import { requestIdFrom } from '@/shared/request-id';

/**
 * Wrap a Route Handler: every response carries `x-request-id`, and thrown errors become
 * RFC 9457 problem responses. Unexpected errors are logged (without request bodies) and hidden.
 */
export function route(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const requestId = requestIdFrom(request.headers);
    try {
      const response = await handler(request);
      response.headers.set('x-request-id', requestId);
      return response;
    } catch (error) {
      if (!isAppError(error)) {
        logger.error({ requestId, err: error, path: new URL(request.url).pathname }, 'unhandled route error');
      }
      const problem = toProblem(error, { instance: new URL(request.url).pathname, requestId });
      return problemResponse(problem, { 'x-request-id': requestId, 'cache-control': 'no-store' });
    }
  };
}
