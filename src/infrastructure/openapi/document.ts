import { z } from 'zod';
import {
  CAPABILITIES,
  ROLES,
  createOrganizationSchema,
  setActiveOrganizationSchema,
  updateOrganizationSchema,
} from '@/modules/organizations';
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
const membershipSchema = z.object({
  organizationId: z.string(),
  name: z.string(),
  slug: z.string(),
  roles: z.array(z.enum(ROLES)),
  capabilities: z.array(z.enum(CAPABILITIES)),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

const currentUserSchema = z.object({
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.email(),
    emailVerified: z.boolean(),
    isPlatformAdmin: z.boolean(),
  }),
  memberships: z.array(membershipSchema),
  activeOrganizationId: z.string().nullable(),
  permissions: z.array(z.string()),
});

const organizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  legalName: z.string(),
  capabilities: z.array(z.enum(CAPABILITIES)),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  country: z.string(),
  timeZone: z.string(),
  defaultCurrency: z.string(),
  defaultLocale: z.string(),
  taxNumber: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
});

const jsonSchema = (schema: z.ZodType, io: 'input' | 'output' = 'output') => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { target: 'draft-2020-12', io });
  return rest;
};

const jsonBody = (schema: z.ZodType) => ({
  required: true,
  content: { 'application/json': { schema: jsonSchema(schema, 'input') } },
});
const ok = (description: string, ref: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});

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
          description:
            'Requires a session cookie from /api/auth/sign-in/email. Includes memberships, the validated active organization and its effective permissions.',
          responses: {
            '200': {
              description: 'Current user.',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CurrentUser' } } },
            },
            '401': problemResponse('Not signed in (UNAUTHENTICATED).'),
          },
        },
      },
      '/api/v1/me/active-organization': {
        post: {
          operationId: 'setActiveOrganization',
          tags: ['organizations'],
          summary: 'Switch the active organization (membership required)',
          requestBody: jsonBody(setActiveOrganizationSchema),
          responses: {
            '204': { description: 'Switched.' },
            '401': problemResponse('Not signed in.'),
            '403': problemResponse('Cross-origin request.'),
            '404': problemResponse('Not a member of that organization (NOT_FOUND).'),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
          },
        },
      },
      '/api/v1/organizations': {
        get: {
          operationId: 'listMyOrganizations',
          tags: ['organizations'],
          summary: 'Organizations the user belongs to',
          responses: {
            '200': {
              description: 'Memberships, oldest first.',
              content: { 'application/json': { schema: jsonSchema(z.object({ data: z.array(membershipSchema) })) } },
            },
            '401': problemResponse('Not signed in.'),
          },
        },
        post: {
          operationId: 'createOrganization',
          tags: ['organizations'],
          summary: 'Create an organization; the caller becomes Owner and it becomes active (FR-ORG-01)',
          requestBody: jsonBody(createOrganizationSchema),
          responses: {
            '201': ok('Created membership.', 'Membership'),
            '401': problemResponse('Not signed in.'),
            '403': problemResponse('Email not verified, or cross-origin request.'),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
          },
        },
      },
      '/api/v1/organization': {
        get: {
          operationId: 'getActiveOrganization',
          tags: ['organizations'],
          summary: "Active organization profile with the caller's roles and permissions",
          responses: {
            '200': {
              description: 'Profile.',
              content: {
                'application/json': {
                  schema: jsonSchema(
                    z.object({
                      organization: organizationSchema,
                      membership: z.object({ roles: z.array(z.enum(ROLES)), permissions: z.array(z.string()) }),
                    }),
                  ),
                },
              },
            },
            '401': problemResponse('Not signed in.'),
            '403': problemResponse('No organization (reason NO_ORGANIZATION) or suspended (ORGANIZATION_SUSPENDED).'),
          },
        },
        patch: {
          operationId: 'updateActiveOrganization',
          tags: ['organizations'],
          summary: 'Update the active organization profile (organization:update)',
          requestBody: jsonBody(updateOrganizationSchema),
          responses: {
            '200': {
              description: 'Updated profile.',
              content: { 'application/json': { schema: jsonSchema(z.object({ organization: organizationSchema })) } },
            },
            '401': problemResponse('Not signed in.'),
            '403': problemResponse('Missing permission, suspended organization or cross-origin request.'),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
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
        Membership: jsonSchema(membershipSchema),
      },
    },
  };
}
