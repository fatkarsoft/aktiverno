import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /api/v1/openapi.json', () => {
  it('serves the OpenAPI 3.1 document', async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toMatchObject({ openapi: '3.1.0', info: { title: 'Aktiverno API' } });
  });
});
