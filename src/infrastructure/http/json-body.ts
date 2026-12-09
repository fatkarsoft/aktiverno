import type { z } from 'zod';
import { AppError } from '@/shared/errors';
import { fromZodError } from '@/shared/problem-details';

/** Parse and validate a JSON request body; invalid JSON or schema violations become 422 problem responses. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError('VALIDATION_FAILED', 'The request body must be valid JSON.');
  }
  const result = schema.safeParse(body);
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

/** Like `readJson`, for actions whose body is optional: an empty body counts as `{}`. */
export async function readOptionalJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const text = await request.text();
  let body: unknown = {};
  if (text.trim() !== '') {
    try {
      body = JSON.parse(text);
    } catch {
      throw new AppError('VALIDATION_FAILED', 'The request body must be valid JSON.');
    }
  }
  const result = schema.safeParse(body);
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

/** Parse and validate query parameters (first value of each name); violations become 422 problem responses. */
export function readQuery<S extends z.ZodType>(request: Request, schema: S): z.infer<S> {
  const result = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

export const json = (body: unknown, init: { status?: number } = {}) =>
  Response.json(body, { status: init.status ?? 200, headers: { 'cache-control': 'no-store' } });
