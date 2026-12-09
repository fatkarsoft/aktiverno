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
      '/api/v1/admin/organizations',
      '/api/v1/admin/organizations/{id}',
      '/api/v1/admin/organizations/{id}/members/{memberId}/set-password-link',
      '/api/v1/admin/organizations/{id}/support-access',
      '/api/v1/admin/organizations/{id}/support/bookings',
      '/api/v1/admin/organizations/{id}/support/bookings/{bookingId}',
      '/api/v1/admin/users',
      '/api/v1/admin/users/{id}',
      '/api/v1/admin/users/{id}/sessions',
      '/api/v1/admin/users/{id}/set-password-link',
      '/api/v1/admin/audit',
      '/api/v1/members',
      '/api/v1/members/{id}/set-password-link',
      '/api/v1/organization',
      '/api/v1/organization/support-accesses',
      '/api/v1/resource-pools',
      '/api/v1/resource-pools/{id}',
      '/api/v1/resource-pools/{id}/units',
      '/api/v1/resource-units/{id}',
      '/api/v1/resource-unavailabilities',
      '/api/v1/resource-unavailabilities/{id}',
      '/api/v1/activities/{id}/schedules',
      '/api/v1/schedules/{id}',
      '/api/v1/activities/{id}/sessions',
      '/api/v1/sessions/{id}',
      '/api/v1/activities/{id}/availability/sessions',
      '/api/v1/activities/{id}/availability/rental',
      '/api/v1/activities/{id}/availability/slots',
      '/api/v1/bookings',
      '/api/v1/bookings/quote',
      '/api/v1/bookings/search',
      '/api/v1/bookings/attention',
      '/api/v1/bookings/parties',
      '/api/v1/reports/bookings',
      '/api/v1/reports/bookings/export',
      '/api/v1/reports/occupancy',
      '/api/v1/dashboard',
      '/api/v1/bookings/{id}',
      '/api/v1/bookings/{id}/quote-change',
      '/api/v1/bookings/{id}/change/approve',
      '/api/v1/bookings/{id}/change/reject',
      '/api/v1/bookings/{id}/change/withdraw',
      '/api/v1/bookings/{id}/complete',
      '/api/v1/bookings/{id}/no-show',
      '/api/v1/bookings/{id}/history',
      '/api/v1/bookings/{id}/cancel',
      '/api/v1/bookings/{id}/confirm',
      '/api/v1/bookings/{id}/reject',
      '/api/v1/providers',
      '/api/v1/providers/{providerId}/activities',
      '/api/v1/providers/{providerId}/activities/{id}',
      '/api/v1/providers/{providerId}/activities/{id}/availability/sessions',
      '/api/v1/providers/{providerId}/activities/{id}/availability/rental',
      '/api/v1/providers/{providerId}/activities/{id}/availability/slots',
      '/api/v1/providers/{providerId}/bookings/quote',
      '/api/v1/providers/{providerId}/bookings',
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

  it('declares the path parameters of every templated path', () => {
    for (const [path, item] of Object.entries(doc.paths)) {
      const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      if (names.length > 0)
        expect(item, path).toHaveProperty(
          'parameters',
          names.map((name) => expect.objectContaining({ name, in: 'path' })),
        );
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
