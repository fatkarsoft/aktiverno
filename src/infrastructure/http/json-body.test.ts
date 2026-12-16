import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MAX_JSON_BODY_BYTES, readJson, readOptionalJson } from './json-body';

const schema = z.object({ note: z.string() }).strict();
const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/v1/x', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);

describe('JSON bodies', () => {
  it('reads a body within the limit', async () => {
    const note = 'ş'.repeat(1000);
    await expect(readJson(post(JSON.stringify({ note })), schema)).resolves.toEqual({ note });
    await expect(readOptionalJson(post(''), z.object({}).strict())).resolves.toEqual({});
  });

  it('refuses a body over the limit, declared or not', async () => {
    const big = JSON.stringify({ note: 'x'.repeat(MAX_JSON_BODY_BYTES) });
    await expect(readJson(post(big), schema)).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    // A stream without Content-Length is cut off while reading.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 20; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(8 * 1024)));
        controller.close();
      },
    });
    await expect(readOptionalJson(post(stream), schema)).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    await expect(
      readJson(post('{}', { 'content-length': String(MAX_JSON_BODY_BYTES + 1) }), schema),
    ).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('reports invalid JSON as a validation problem', async () => {
    await expect(readJson(post('{'), schema)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});
