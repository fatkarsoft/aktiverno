import type { z } from 'zod';
import { AppError } from '@/shared/errors';
import { fromZodError } from '@/shared/problem-details';

/**
 * Largest JSON body the API reads (SPR-013-T006, ASVS 13.1.3): every request body is a small form (the longest fields are
 * 4000-character descriptions). Larger bodies are refused with 413 before they are held in memory.
 */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

/** The raw body, read at most up to the limit (a missing or wrong Content-Length does not get past it). */
export async function readLimitedBytes(request: Request, limit = MAX_JSON_BODY_BYTES): Promise<Uint8Array> {
  const tooLarge = () => new AppError('PAYLOAD_TOO_LARGE', `The request body must not exceed ${limit / 1024} KiB.`);
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw tooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      // Cancellation can stay pending (e.g. a teed stream); the 413 does not wait for it.
      void reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The body as UTF-8 text, within the limit. */
export async function readLimitedText(request: Request, limit = MAX_JSON_BODY_BYTES): Promise<string> {
  return new TextDecoder().decode(await readLimitedBytes(request, limit));
}

/** Parse and validate a JSON request body; invalid JSON or schema violations become 422 problem responses. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  const text = await readLimitedText(request);
  try {
    body = JSON.parse(text);
  } catch {
    throw new AppError('VALIDATION_FAILED', 'The request body must be valid JSON.');
  }
  const result = schema.safeParse(body);
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

/** Like `readJson`, for actions whose body is optional: an empty body counts as `{}`. */
export async function readOptionalJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const text = await readLimitedText(request);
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
