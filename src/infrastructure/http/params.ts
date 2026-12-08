import { AppError } from '@/shared/errors';

/** A single path segment parameter; anything malformed is reported as not found. */
export function idParam(params: Record<string, string | string[] | undefined>, name = 'id'): string {
  const value = params[name];
  if (typeof value !== 'string' || value.length === 0 || value.length > 64)
    throw new AppError('NOT_FOUND', 'Not found.');
  return value;
}
