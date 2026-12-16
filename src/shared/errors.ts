/**
 * Typed application errors. Domain and application code throw these; delivery adapters
 * map them to RFC 9457 Problem Details (see problem-details.ts and docs/API_CONTRACT.md §2).
 */

export const errorCodes = {
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  CAPACITY_EXCEEDED: 409,
  SESSION_NOT_BOOKABLE: 409,
  CUTOFF_PASSED: 409,
  PARTNERSHIP_INACTIVE: 403,
  INVALID_STATE_TRANSITION: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  REQUEST_IN_PROGRESS: 409,
  PRECONDITION_FAILED: 412,
  CAPACITY_CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof errorCodes;

/** A field-level problem; `pointer` is a JSON Pointer into the request body (RFC 6901). */
export type FieldError = { pointer: string; code: string; message?: string };

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly errors: readonly FieldError[];
  /** Extra, non-sensitive members added to the problem document (e.g. `availableSeats`). */
  readonly extensions: Readonly<Record<string, unknown>>;

  constructor(
    code: ErrorCode,
    message: string,
    options: { errors?: FieldError[]; extensions?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = errorCodes[code];
    this.errors = options.errors ?? [];
    this.extensions = options.extensions ?? {};
  }
}

export const isAppError = (value: unknown): value is AppError => value instanceof AppError;
