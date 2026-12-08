import { AppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';

/** A single path segment parameter; anything malformed is reported as not found. */
export function idParam(params: Record<string, string | string[] | undefined>, name = 'id'): string {
  const value = params[name];
  if (typeof value !== 'string' || value.length === 0 || value.length > 64)
    throw new AppError('NOT_FOUND', 'Not found.');
  return value;
}

/** A UUID path parameter (UUID columns); anything else is reported as not found instead of reaching the database. */
export function uuidParam(params: Record<string, string | string[] | undefined>, name = 'id'): string {
  const value = idParam(params, name);
  if (!isUuid(value)) throw new AppError('NOT_FOUND', 'Not found.');
  return value;
}
