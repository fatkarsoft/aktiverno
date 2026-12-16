import { z } from 'zod';
import { AppError, isAppError, type ErrorCode, type FieldError } from './errors';

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';
const PROBLEM_TYPE_BASE = 'https://aktiverno.com/problems/';

/** RFC 9457 problem document with Aktiverno extensions (`code`, `requestId`, `errors`). */
export const problemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string().optional(),
    instance: z.string().optional(),
    code: z.string(),
    requestId: z.string().optional(),
    errors: z.array(z.object({ pointer: z.string(), code: z.string(), message: z.string().optional() })).optional(),
  })
  .catchall(z.unknown());

export type Problem = z.infer<typeof problemSchema>;

const titles: Record<ErrorCode, string> = {
  VALIDATION_FAILED: 'Validation failed',
  UNAUTHENTICATED: 'Authentication required',
  FORBIDDEN: 'Forbidden',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  CAPACITY_EXCEEDED: 'Not enough capacity',
  SESSION_NOT_BOOKABLE: 'Session is not bookable',
  CUTOFF_PASSED: 'Cut-off time has passed',
  PARTNERSHIP_INACTIVE: 'Partnership is not active',
  INVALID_STATE_TRANSITION: 'Invalid state transition',
  IDEMPOTENCY_KEY_REUSED: 'Idempotency key reused with a different request',
  REQUEST_IN_PROGRESS: 'Request already in progress',
  PRECONDITION_FAILED: 'Precondition failed',
  CAPACITY_CONFLICT: 'Capacity change conflicts with existing bookings',
  RATE_LIMITED: 'Too many requests',
  PAYLOAD_TOO_LARGE: 'Request body too large',
  SERVICE_UNAVAILABLE: 'Service unavailable',
  INTERNAL: 'Internal server error',
};

const slug = (code: ErrorCode) => code.toLowerCase().replaceAll('_', '-');

/**
 * Convert any thrown value into a problem document. Unknown errors become a generic 500
 * whose detail never leaks internal messages or stack traces.
 */
export function toProblem(error: unknown, context: { instance?: string; requestId?: string } = {}): Problem {
  const appError: AppError = isAppError(error) ? error : new AppError('INTERNAL', 'An unexpected error occurred.');
  const problem: Problem = {
    ...appError.extensions,
    type: PROBLEM_TYPE_BASE + slug(appError.code),
    title: titles[appError.code],
    status: appError.status,
    detail: appError.message,
    code: appError.code,
  };
  if (context.instance) problem.instance = context.instance;
  if (context.requestId) problem.requestId = context.requestId;
  if (appError.errors.length > 0) problem.errors = [...appError.errors];
  return problem;
}

/** Map a Zod validation failure to field errors with JSON Pointers. */
export function fromZodError(error: z.ZodError, message = 'The request is invalid.'): AppError {
  const errors: FieldError[] = error.issues.map((issue) => ({
    // RFC 6901: the empty string points at the whole document (e.g. `null` sent for an object).
    pointer: issue.path.map((part) => '/' + String(part).replaceAll('~', '~0').replaceAll('/', '~1')).join(''),
    code: issue.code.toUpperCase(),
    message: issue.message,
  }));
  return new AppError('VALIDATION_FAILED', message, { errors });
}

/** Build a Web `Response` for a problem (used by Route Handlers). */
export function problemResponse(problem: Problem, init: HeadersInit = {}): Response {
  // Normalize every HeadersInit form (record, Headers instance, [name, value] pairs).
  const headers = new Headers(init);
  headers.set('content-type', PROBLEM_CONTENT_TYPE);
  return new Response(JSON.stringify(problem), { status: problem.status, headers });
}
