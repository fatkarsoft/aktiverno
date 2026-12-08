import { describe, expect, it } from 'vitest';
import { buildOpenApiDocument } from './document';

describe('OpenAPI document', () => {
  const doc = buildOpenApiDocument();

  it('is an OpenAPI 3.1 document with info and paths', () => {
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title).toBe('Aktiverno API');
    expect(Object.keys(doc.paths)).toEqual([
      '/api/health/live',
      '/api/health/ready',
      '/api/v1/me',
      '/api/v1/me/active-organization',
      '/api/v1/organizations',
      '/api/v1/organization',
      '/api/v1/resource-pools',
      '/api/v1/resource-pools/{id}',
      '/api/v1/resource-pools/{id}/units',
      '/api/v1/resource-units/{id}',
      '/api/v1/resource-unavailabilities',
      '/api/v1/resource-unavailabilities/{id}',
      '/api/v1/openapi.json',
    ]);
  });

  it('exposes the Problem Details schema generated from Zod', () => {
    const problem = doc.components.schemas.Problem as { type: string; required: string[]; properties: object };
    expect(problem.type).toBe('object');
    expect(problem.required).toEqual(expect.arrayContaining(['type', 'title', 'status', 'code']));
    expect(problem).not.toHaveProperty('$schema');
  });

  it('only references components that exist', () => {
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(doc.components.schemas).toHaveProperty(ref!);
  });

  it('declares the path parameter of every templated path', () => {
    for (const [path, item] of Object.entries(doc.paths)) {
      if (path.includes('{id}'))
        expect(item, path).toHaveProperty('parameters', [expect.objectContaining({ name: 'id', in: 'path' })]);
    }
  });

  it('gives every operation a unique operationId', () => {
    const methods = new Set(['get', 'post', 'put', 'patch', 'delete']);
    const ids = Object.values(doc.paths).flatMap((item) =>
      Object.entries(item)
        .filter(([key]) => methods.has(key))
        .map(([, op]) => (op as { operationId: string }).operationId),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});
