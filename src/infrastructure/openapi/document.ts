import { z } from 'zod';
import { problemSchema } from '@/shared/problem-details';

/**
 * OpenAPI 3.1 document (docs/API_CONTRACT.md). Schemas are generated from the same Zod schemas that
 * validate requests (Zod 4 `toJSONSchema`, no extra dependency — TD-029). Each module adds its paths here
 * as `/api/v1` endpoints are implemented.
 */
const readinessSchema = z.object({
  status: z.enum(['ready', 'degraded', 'not_ready']),
  checks: z.object({
    database: z.enum(['up', 'down', 'not_configured', 'unsupported']),
    redis: z.enum(['up', 'down', 'not_configured', 'unsupported']),
  }),
});

// OpenAPI 3.1 schemas are JSON Schema 2020-12; the `$schema` keyword is dropped inside the document.
const currentUserSchema = z.object({
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.email(),
    emailVerified: z.boolean(),
    isPlatformAdmin: z.boolean(),
  }),
});

const jsonSchema = (schema: z.ZodType) => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output' });
  return rest;
};

const problemResponse = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
});

export function buildOpenApiDocument(serverUrl = '/') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Aktiverno API',
      version: '1.0.0',
      description: 'Multi-tenant B2B API for tourism activity reservations. Errors use RFC 9457 Problem Details.',
    },
    servers: [{ url: serverUrl }],
    paths: {
      '/api/health/live': {
        get: {
          operationId: 'getLiveness',
          tags: ['health'],
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'The process is running.',
              content: { 'application/json': { schema: jsonSchema(z.object({ status: z.literal('ok') })) } },
            },
          },
        },
      },
      '/api/health/ready': {
        get: {
          operationId: 'getReadiness',
          tags: ['health'],
          summary: 'Readiness probe (PostgreSQL required, Redis optional)',
          responses: {
            '200': {
              description: 'Ready or degraded.',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Readiness' } } },
            },
            '503': {
              description: 'Database unavailable.',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Readiness' } } },
            },
          },
        },
      },
      '/api/v1/me': {
        get: {
          operationId: 'getCurrentUser',
          tags: ['identity'],
          summary: 'The signed-in user',
          description: 'Requires a session cookie from /api/auth/sign-in/email. Organizations are added in Sprint 3.',
          responses: {
            '200': {
              description: 'Current user.',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CurrentUser' } } },
            },
            '401': problemResponse('Not signed in (UNAUTHENTICATED).'),
          },
        },
      },
      '/api/v1/openapi.json': {
        get: {
          operationId: 'getOpenApiDocument',
          tags: ['meta'],
          summary: 'This OpenAPI document',
          responses: {
            '200': {
              description: 'OpenAPI 3.1 document.',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
            default: problemResponse('Error'),
          },
        },
      },
    },
    components: {
      schemas: {
        Problem: jsonSchema(problemSchema),
        Readiness: jsonSchema(readinessSchema),
        CurrentUser: jsonSchema(currentUserSchema),
      },
    },
  };
}
