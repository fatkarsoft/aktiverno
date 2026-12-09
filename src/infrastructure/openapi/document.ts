import { z } from 'zod';
import {
  ORGANIZATION_KINDS,
  ROLES,
  addMemberSchema,
  adminCreateOrganizationSchema,
  adminUpdateOrganizationSchema,
  adminUpdateUserSchema,
  startSupportAccessSchema,
  setActiveOrganizationSchema,
  updateOrganizationSchema,
} from '@/modules/organizations';
import {
  cancelBookingSchema,
  changeSlotSchema,
  agencyBookingSchema,
  createBookingSchema,
  modifyBookingSchema,
  createPoolSchema,
  createSessionSchema,
  createUnavailabilitySchema,
  createUnitSchema,
  priceSchema,
  quoteSchema,
  scheduleSchema,
  updatePoolSchema,
  updateSessionSchema,
  updateUnitSchema,
} from '@/modules/reservations';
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
  kind: z.enum(ORGANIZATION_KINDS),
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
  kind: z.enum(ORGANIZATION_KINDS),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  taxNumber: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
});

const jsonSchema = (schema: z.ZodType, io: 'input' | 'output' = 'output') => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { target: 'draft-2020-12', io });
  return rest;
};

/** `{id}` path parameter (UUIDs for resources). */
const pathParameter = (name: string) => ({ name, in: 'path', required: true, schema: { type: 'string' } }) as const;
const idParameter = pathParameter('id');
const providerParameter = pathParameter('providerId');

const jsonBody = (schema: z.ZodType) => ({
  required: true,
  content: { 'application/json': { schema: jsonSchema(schema, 'input') } },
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
      },
      '/api/v1/admin/organizations': {
        get: {
          operationId: 'adminListOrganizations',
          tags: ['platform-admin'],
          summary: 'All organizations and agencies (platform admin, ADR-0012)',
          responses: {
            '200': { description: 'Organizations, newest first.' },
            '401': problemResponse('Not signed in.'),
            '404': problemResponse('Not a platform admin.'),
          },
        },
        post: {
          operationId: 'adminCreateOrganization',
          tags: ['platform-admin'],
          summary: 'Create an organization or agency with its first user (owner); returns a set-password link',
          requestBody: jsonBody(adminCreateOrganizationSchema),
          responses: {
            '201': { description: 'Created; `setPasswordLink` is null when the owner already has a password.' },
            '401': problemResponse('Not signed in.'),
            '404': problemResponse('Not a platform admin.'),
            '409': problemResponse('The owner already belongs to an organization (USER_HAS_ORGANIZATION).'),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
          },
        },
      },
      '/api/v1/admin/organizations/{id}': {
        parameters: [idParameter],
        get: {
          operationId: 'adminGetOrganization',
          tags: ['platform-admin'],
          summary: 'Organization profile and members (with password status)',
          responses: { '200': { description: 'Profile and members.' }, '404': problemResponse('Not found.') },
        },
        patch: {
          operationId: 'adminSetOrganizationStatus',
          tags: ['platform-admin'],
          summary: 'Suspend or reactivate an organization',
          requestBody: jsonBody(adminUpdateOrganizationSchema),
          responses: { '200': { description: 'Updated profile.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/admin/organizations/{id}/members/{memberId}/set-password-link': {
        parameters: [idParameter, pathParameter('memberId')],
        post: {
          operationId: 'adminIssueSetPasswordLink',
          tags: ['platform-admin'],
          summary: 'New set-password link (7 days) for a member without a password',
          responses: {
            '201': { description: '`{ url, expiresAt }`.' },
            '404': problemResponse('Not found.'),
            '409': problemResponse('Password already set (PASSWORD_ALREADY_SET).'),
          },
        },
      },
      '/api/v1/admin/organizations/{id}/support-access': {
        parameters: [idParameter],
        get: {
          operationId: 'adminListSupportAccesses',
          tags: ['platform-admin'],
          summary: "Support accesses to an organization: the caller's open one (`mine`) and the latest by any admin",
          responses: { '200': { description: '`{ mine, recent }`.' }, '404': problemResponse('Not found.') },
        },
        post: {
          operationId: 'adminStartSupportAccess',
          tags: ['platform-admin'],
          summary: 'Open a read-only, audited, time-limited support access with a reason (Q-13)',
          requestBody: jsonBody(startSupportAccessSchema),
          responses: {
            '201': { description: 'The access.' },
            '404': problemResponse('Not found.'),
            '409': problemResponse('An access is already open (SUPPORT_ACCESS_ACTIVE).'),
            '422': problemResponse('Reason shorter than 10 characters or invalid duration.'),
          },
        },
        delete: {
          operationId: 'adminEndSupportAccess',
          tags: ['platform-admin'],
          summary: "End the caller's open support access early",
          responses: { '204': { description: 'Ended (or none was open).' } },
        },
      },
      '/api/v1/admin/organizations/{id}/support/bookings': {
        parameters: [idParameter],
        get: {
          operationId: 'supportListBookings',
          tags: ['platform-admin'],
          summary: "The organization's bookings under an open support access (same query as listBookings; audited)",
          responses: {
            '200': { description: '`{ data: Booking[], nextCursor }`.' },
            '403': problemResponse('No open support access (SUPPORT_ACCESS_REQUIRED).'),
          },
        },
      },
      '/api/v1/admin/organizations/{id}/support/bookings/{bookingId}': {
        parameters: [idParameter, pathParameter('bookingId')],
        get: {
          operationId: 'supportGetBooking',
          tags: ['platform-admin'],
          summary: 'One booking with its history under an open support access (audited)',
          responses: {
            '200': { description: '`{ booking, history }`.' },
            '403': problemResponse('No open support access (SUPPORT_ACCESS_REQUIRED).'),
            '404': problemResponse('Not found.'),
          },
        },
      },
      '/api/v1/admin/users': {
        get: {
          operationId: 'adminListUsers',
          tags: ['platform-admin'],
          summary: 'Every account with its memberships, newest first (audited read)',
          parameters: [
            { name: 'q', in: 'query', required: false, schema: { type: 'string', minLength: 2, maxLength: 100 } },
            {
              name: 'status',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['active', 'blocked', 'admin'] },
            },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
            { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: '`{ data: User[], nextCursor }`.' },
            '404': problemResponse('Not a platform admin.'),
          },
        },
      },
      '/api/v1/admin/users/{id}': {
        parameters: [idParameter],
        get: {
          operationId: 'adminGetUser',
          tags: ['platform-admin'],
          summary: 'One account: memberships, password status, open sessions, last activity (audited read)',
          responses: { '200': { description: 'The user.' }, '404': problemResponse('Not found.') },
        },
        patch: {
          operationId: 'adminSetUserBlocked',
          tags: ['platform-admin'],
          summary: 'Block (sessions end, sign-in refused with ACCOUNT_DISABLED) or unblock an account',
          requestBody: jsonBody(adminUpdateUserSchema),
          responses: {
            '200': { description: 'The user.' },
            '404': problemResponse('Not found.'),
            '409': problemResponse('Platform admin account (PLATFORM_ADMIN_ACCOUNT).'),
          },
        },
      },
      '/api/v1/admin/users/{id}/sessions': {
        parameters: [idParameter],
        delete: {
          operationId: 'adminRevokeUserSessions',
          tags: ['platform-admin'],
          summary: 'Sign the user out everywhere',
          responses: { '200': { description: '`{ sessionsRevoked }`.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/admin/users/{id}/set-password-link': {
        parameters: [idParameter],
        post: {
          operationId: 'adminIssueUserSetPasswordLink',
          tags: ['platform-admin'],
          summary: 'New set-password link (7 days) for a user without a password',
          responses: {
            '201': { description: '`{ url, expiresAt }`.' },
            '404': problemResponse('Not found.'),
            '409': problemResponse('Password already set (PASSWORD_ALREADY_SET).'),
          },
        },
      },
      '/api/v1/admin/audit': {
        get: {
          operationId: 'adminSearchAudit',
          tags: ['platform-admin'],
          summary: 'The audit log, newest first; filters combine (the read itself is audited)',
          parameters: [
            ...['organizationId', 'actorUserId', 'targetType', 'targetId'].map((name) => ({
              name,
              in: 'query' as const,
              required: false,
              schema: { type: 'string' },
            })),
            {
              name: 'actorType',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['USER', 'SYSTEM', 'PLATFORM_ADMIN'] },
            },
            {
              name: 'action',
              in: 'query',
              required: false,
              description: 'Exact action or a prefix ending in `.` or `_` (e.g. `booking.`).',
              schema: { type: 'string' },
            },
            {
              name: 'views',
              in: 'query',
              required: false,
              description: "`true`: include platform admins' page views (hidden by default).",
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            { name: 'from', in: 'query', required: false, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: false, schema: { type: 'string', format: 'date' } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1 } },
            { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: '`{ data: AuditEntry[], nextCursor }`.' },
            '404': problemResponse('Not a platform admin.'),
            '422': problemResponse('Invalid filter or CURSOR_INVALID.'),
          },
        },
      },
      '/api/v1/members': {
        get: {
          operationId: 'listMembers',
          tags: ['organizations'],
          summary: 'Members of the active organization',
          responses: {
            '200': { description: 'Members with `passwordSet`.' },
            '401': problemResponse('Not signed in.'),
          },
        },
        post: {
          operationId: 'addMember',
          tags: ['organizations'],
          summary: 'Add a person with a role (member:invite); returns a set-password link',
          requestBody: jsonBody(addMemberSchema),
          responses: {
            '201': { description: '`{ member, setPasswordLink }`.' },
            '403': problemResponse('Missing permission or owner role reserved (OWNER_ROLE_RESERVED).'),
            '409': problemResponse(
              'Already a member (ALREADY_MEMBER) or in another organization (USER_HAS_ORGANIZATION).',
            ),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
          },
        },
      },
      '/api/v1/members/{id}/set-password-link': {
        parameters: [idParameter],
        post: {
          operationId: 'issueMemberSetPasswordLink',
          tags: ['organizations'],
          summary: 'New set-password link for a member without a password (member:invite)',
          responses: {
            '201': { description: '`{ url, expiresAt }`.' },
            '404': problemResponse('Member not found.'),
            '409': problemResponse('Password already set (PASSWORD_ALREADY_SET).'),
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
      '/api/v1/organization/support-accesses': {
        get: {
          operationId: 'listOwnSupportAccesses',
          tags: ['organizations'],
          summary: 'Who from Aktiverno opened support access to the active organization, when and why (audit:read)',
          parameters: [
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } },
            { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: '`{ data: SupportAccess[], nextCursor }`, newest first.' },
            '403': problemResponse('No permission.'),
          },
        },
      },
      '/api/v1/resource-pools': {
        get: {
          operationId: 'listResourcePools',
          tags: ['resources'],
          summary: 'Resource pools (operator; ?archived=true)',
          responses: {
            '200': { description: 'Pools.' },
            '403': problemResponse('Not a provider organization (KIND_REQUIRED).'),
          },
        },
        post: {
          operationId: 'createResourcePool',
          tags: ['resources'],
          summary: 'Create a pool (resource:manage)',
          requestBody: jsonBody(createPoolSchema),
          responses: {
            '201': { description: 'Created.' },
            '409': problemResponse('DUPLICATE_NAME'),
            '422': problemResponse('VALIDATION_FAILED'),
          },
        },
      },
      '/api/v1/resource-pools/{id}': {
        parameters: [idParameter],
        get: {
          operationId: 'getResourcePool',
          tags: ['resources'],
          summary: 'Pool with units and upcoming unavailability',
          responses: { '200': { description: 'Pool.' }, '404': problemResponse('NOT_FOUND') },
        },
        patch: {
          operationId: 'updateResourcePool',
          tags: ['resources'],
          summary: 'Rename, change quantity, archive (resource:manage)',
          requestBody: jsonBody(updatePoolSchema),
          responses: {
            '200': { description: 'Updated pool.' },
            '409': problemResponse('CAPACITY_CONFLICT, QUANTITY_FROM_UNITS, DUPLICATE_NAME'),
          },
        },
      },
      '/api/v1/resource-pools/{id}/units': {
        parameters: [idParameter],
        get: {
          operationId: 'listResourceUnits',
          tags: ['resources'],
          summary: 'Units of a pool',
          responses: { '200': { description: 'Units.' } },
        },
        post: {
          operationId: 'createResourceUnit',
          tags: ['resources'],
          summary: 'Add a unit (pool tracks units; quantity +1)',
          requestBody: jsonBody(createUnitSchema),
          responses: {
            '201': { description: 'Created.' },
            '409': problemResponse('UNITS_NOT_TRACKED, DUPLICATE_CODE'),
          },
        },
      },
      '/api/v1/resource-units/{id}': {
        parameters: [idParameter],
        patch: {
          operationId: 'updateResourceUnit',
          tags: ['resources'],
          summary: 'Rename, retire or reactivate a unit',
          requestBody: jsonBody(updateUnitSchema),
          responses: {
            '200': { description: 'Updated.' },
            '409': problemResponse('CAPACITY_CONFLICT, UNIT_HAS_UNAVAILABILITY'),
          },
        },
      },
      '/api/v1/resource-unavailabilities': {
        get: {
          operationId: 'listResourceUnavailability',
          tags: ['resources'],
          summary: 'Current and upcoming unavailability (?poolId, ?past=true)',
          responses: { '200': { description: 'Windows.' } },
        },
        post: {
          operationId: 'createResourceUnavailability',
          tags: ['resources'],
          summary: 'Mark resources unavailable; wall times in the organization time zone',
          requestBody: jsonBody(createUnavailabilitySchema),
          responses: {
            '201': { description: 'Created.' },
            '409': problemResponse('CAPACITY_CONFLICT, UNIT_ALREADY_UNAVAILABLE'),
            '422': problemResponse('VALIDATION_FAILED'),
          },
        },
      },
      '/api/v1/resource-unavailabilities/{id}': {
        parameters: [idParameter],
        delete: {
          operationId: 'deleteResourceUnavailability',
          tags: ['resources'],
          summary: 'Remove an unavailable period',
          responses: { '204': { description: 'Deleted.' }, '404': problemResponse('NOT_FOUND') },
        },
      },
      '/api/v1/activities/{id}/schedules': {
        parameters: [idParameter],
        get: {
          operationId: 'listSchedules',
          tags: ['sessions'],
          summary: 'Session plans of an activity',
          responses: { '200': { description: 'Plans.' }, '404': problemResponse('Activity not found.') },
        },
        post: {
          operationId: 'createSchedule',
          tags: ['sessions'],
          summary: 'Add a session plan; sessions are generated for 90 days (schedule:manage)',
          requestBody: jsonBody(scheduleSchema),
          responses: {
            '201': { description: '`{ schedule, created, removed }`.' },
            '409': problemResponse('Not a SESSION-mode activity (NOT_SESSION_MODE) or no duration (DURATION_MISSING).'),
            '422': problemResponse('Invalid body (VALIDATION_FAILED).'),
          },
        },
      },
      '/api/v1/schedules/{id}': {
        parameters: [idParameter],
        put: {
          operationId: 'updateSchedule',
          tags: ['sessions'],
          summary: 'Replace a plan; future open sessions without bookings follow it (schedule:manage)',
          requestBody: jsonBody(scheduleSchema),
          responses: {
            '200': { description: '`{ schedule, created, removed }`.' },
            '404': problemResponse('Not found.'),
          },
        },
        delete: {
          operationId: 'deleteSchedule',
          tags: ['sessions'],
          summary: 'Delete a plan and its future open sessions without bookings (schedule:manage)',
          responses: { '200': { description: '`{ removed }`.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/activities/{id}/sessions': {
        parameters: [idParameter],
        get: {
          operationId: 'listSessions',
          tags: ['sessions'],
          summary: 'Sessions starting on the given days (?from=YYYY-MM-DD&to=YYYY-MM-DD, at most 62 days)',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            {
              name: 'to',
              in: 'query',
              required: true,
              description: 'Inclusive; at most 62 days after `from`.',
              schema: { type: 'string', format: 'date' },
            },
          ],
          responses: { '200': { description: 'Sessions.' }, '422': problemResponse('Invalid range.') },
        },
        post: {
          operationId: 'createSession',
          tags: ['sessions'],
          summary: 'Add a stand-alone session (wall time in Europe/Istanbul) (schedule:manage)',
          requestBody: jsonBody(createSessionSchema),
          responses: {
            '201': { description: 'Session.' },
            '409': problemResponse('A session exists at this time (SESSION_EXISTS).'),
            '422': problemResponse('Past or beyond the 90-day horizon (OUT_OF_RANGE).'),
          },
        },
      },
      '/api/v1/sessions/{id}': {
        parameters: [idParameter],
        patch: {
          operationId: 'updateSession',
          tags: ['sessions'],
          summary: 'Close, reopen or cancel a future session, or change its cap (schedule:manage)',
          requestBody: jsonBody(updateSessionSchema),
          responses: {
            '200': { description: 'Session.' },
            '409': problemResponse(
              'SESSION_STARTED, SESSION_CANCELLED, SESSION_HAS_BOOKINGS or CAPACITY_CONFLICT (cap below booked seats).',
            ),
          },
        },
      },
      '/api/v1/activities/{id}/availability/sessions': {
        parameters: [idParameter],
        get: {
          operationId: 'sessionAvailability',
          tags: ['availability'],
          summary: 'Remaining capacity per session (people or resources) with bookability (FR-AVL-01)',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            '200': { description: '`{ data: [{ sessionId, start, status, remaining, bookable, reason }] }`.' },
            '409': problemResponse('Rental activity (NOT_SESSION_MODE).'),
          },
        },
      },
      '/api/v1/activities/{id}/availability/rental': {
        parameters: [idParameter],
        get: {
          operationId: 'rentalAvailability',
          tags: ['availability'],
          summary: 'What can be rented between two wall times (Europe/Istanbul) of one day (FR-AVL-01)',
          parameters: [
            { name: 'start', in: 'query', required: true, schema: { type: 'string', example: '2026-12-14T13:00' } },
            { name: 'end', in: 'query', required: true, schema: { type: 'string', example: '2026-12-14T14:30' } },
          ],
          responses: {
            '200': { description: '`{ start, end, remaining, bookable, reasons[] }`.' },
            '409': problemResponse('Session activity (NOT_RENTAL_MODE).'),
            '422': problemResponse('Invalid range.'),
          },
        },
      },
      '/api/v1/activities/{id}/availability/slots': {
        parameters: [idParameter],
        get: {
          operationId: 'slotAvailability',
          tags: ['availability'],
          summary:
            "A day's start times (every duration within the opening hours) with the resources still free (ADR-0015)",
          parameters: [
            { name: 'date', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            {
              name: 'bookingId',
              in: 'query',
              required: false,
              description: "Editing this booking: its own resources count as free (404 unless it is the caller's).",
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': { description: '`{ data: [{ start, end, remaining, bookable, reason }] }`.' },
            '404': problemResponse('Activity or booking not found.'),
            '422': problemResponse('Not a calendar date.'),
            '409': problemResponse('Session activity (NOT_RENTAL_MODE).'),
          },
        },
      },
      '/api/v1/bookings': {
        get: {
          operationId: 'listBookings',
          tags: ['bookings'],
          summary:
            "Bookings starting on the given days, a page at a time (booking:read): the provider's, or an agency's own",
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'status', in: 'query', required: false, schema: { type: 'string' } },
            {
              name: 'needsDecision',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['true', 'false'] },
            },
            { name: 'activityId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
            { name: 'partyId', in: 'query', required: false, schema: { type: 'string' } },
            { name: 'q', in: 'query', required: false, schema: { type: 'string', minLength: 2, maxLength: 60 } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 200 } },
            { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: '`{ data: Booking[], nextCursor: string | null }`.' },
            '422': problemResponse('Invalid range or CURSOR_INVALID.'),
          },
        },
        post: {
          operationId: 'createBooking',
          tags: ['bookings'],
          summary: 'Confirmed booking by the provider staff (booking:create); optional Idempotency-Key header',
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', maxLength: 100 } },
          ],
          requestBody: jsonBody(createBookingSchema),
          responses: {
            '201': { description: 'Booking.' },
            '200': { description: 'Same booking (retry with the same Idempotency-Key and body).' },
            '409': problemResponse(
              'CAPACITY_EXCEEDED, CUTOFF_PASSED, SESSION_NOT_BOOKABLE, or CONFLICT (ACTIVITY_NOT_ACTIVE).',
            ),
            '422': problemResponse('Invalid body, rental rules (RENTAL_RULES) or IDEMPOTENCY_KEY_REUSED.'),
          },
        },
      },
      '/api/v1/bookings/quote': {
        post: {
          operationId: 'quoteBooking',
          tags: ['bookings'],
          summary: 'Feasibility of a booking now (times, seats, resources), without booking; no price (ADR-0014)',
          requestBody: jsonBody(quoteSchema),
          responses: { '200': { description: 'Quote.' }, '409': problemResponse('Not bookable (see createBooking).') },
        },
      },
      '/api/v1/bookings/search': {
        get: {
          operationId: 'searchBookings',
          tags: ['bookings'],
          summary: 'Quick search by booking number or guest name, any date, at most 8 (booking:read)',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 60 } },
          ],
          responses: { '200': { description: '`{ data: Booking[] }`.' } },
        },
      },
      '/api/v1/bookings/attention': {
        get: {
          operationId: 'getBookingAttention',
          tags: ['bookings'],
          summary:
            'Top bar bell: providers — requests waiting for their decision; agencies — requests waiting for providers (booking:read)',
          responses: { '200': { description: '`{ count, items: Booking[] }` (at most 8 items).' } },
        },
      },
      '/api/v1/bookings/parties': {
        get: {
          operationId: 'listBookingParties',
          tags: ['bookings'],
          summary:
            'Filter options: agencies a provider has bookings from / providers an agency booked with (booking:read)',
          responses: { '200': { description: '`{ data: { id, name }[] }`.' } },
        },
      },
      '/api/v1/reports/bookings': {
        get: {
          operationId: 'bookingReport',
          tags: ['reports'],
          summary: 'Bookings and revenue by activity day, grouped (report:read; report:read-own: own entries)',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            {
              name: 'groupBy',
              in: 'query',
              required: false,
              schema: { type: 'string', enum: ['day', 'month', 'activity', 'party', 'staff'] },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: '`csv`: a CSV download (UTF-8 BOM, `;`, decimal comma) instead of JSON.',
              schema: { type: 'string', enum: ['csv'] },
            },
          ],
          responses: {
            '200': { description: '`{ from, to, groupBy, kind, ownOnly, currency, rows, totals }`, or `text/csv`.' },
            '403': problemResponse('No report permission.'),
            '422': problemResponse('Invalid date or a period over 366 days (RANGE_INVALID).'),
          },
        },
      },
      '/api/v1/reports/bookings/export': {
        get: {
          operationId: 'exportBookings',
          tags: ['reports'],
          summary: 'Every booking of a period (activity day) as CSV; at most 20 000 rows; audited',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          ],
          responses: {
            '200': { description: '`text/csv`.' },
            '403': problemResponse('No report permission.'),
            '422': problemResponse('Invalid period or TOO_MANY_ROWS.'),
          },
        },
      },
      '/api/v1/reports/occupancy': {
        get: {
          operationId: 'occupancyReport',
          tags: ['reports'],
          summary: 'Time-slot occupancy and resource pool usage of a provider (report:read; at most 92 days)',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'groupBy', in: 'query', required: false, schema: { type: 'string', enum: ['day', 'activity'] } },
          ],
          responses: {
            '200': { description: '`{ slots, slotTotals, pools }`.' },
            '403': problemResponse('Not a provider or no report:read.'),
            '422': problemResponse('Invalid period (RANGE_INVALID).'),
          },
        },
      },
      '/api/v1/dashboard': {
        get: {
          operationId: 'getDashboard',
          tags: ['bookings'],
          summary:
            'Start page summary of the active organization (booking:read); shape depends on the organization kind',
          responses: { '200': { description: 'ProviderDashboard | AgencyDashboard.' } },
        },
      },
      '/api/v1/bookings/{id}': {
        parameters: [idParameter],
        get: {
          operationId: 'getBooking',
          tags: ['bookings'],
          summary: 'One booking (booking:read)',
          responses: { '200': { description: 'Booking.' }, '404': problemResponse('Not found.') },
        },
        patch: {
          operationId: 'modifyBooking',
          tags: ['bookings'],
          summary:
            "Modify (booking:update): guest details; new time/amounts applied at once, or for an agency's confirmed booking filed as a change request",
          requestBody: jsonBody(modifyBookingSchema),
          responses: {
            '200': { description: 'Booking (with `pendingChange` when a change request was filed).' },
            '409': problemResponse(
              'CAPACITY_EXCEEDED, CUTOFF_PASSED, INVALID_STATE_TRANSITION (BOOKING_STARTED, MODIFICATION_CUTOFF_PASSED, HOLD_EXPIRED), CONFLICT (CHANGE_PENDING).',
            ),
            '412': problemResponse('VERSION_MISMATCH (expectedVersion).'),
          },
        },
      },
      '/api/v1/bookings/{id}/quote-change': {
        parameters: [idParameter],
        post: {
          operationId: 'quoteBookingChange',
          tags: ['bookings'],
          summary: 'Price and feasibility of a new slot for this booking, without changing it (booking:update)',
          requestBody: jsonBody(changeSlotSchema),
          responses: { '200': { description: 'Quote.' }, '409': problemResponse('Not possible (see modifyBooking).') },
        },
      },
      '/api/v1/bookings/{id}/change/approve': {
        parameters: [idParameter],
        post: {
          operationId: 'approveBookingChange',
          tags: ['bookings'],
          summary:
            "Provider approves an agency's change request (booking:update); optional price — a per-unit price follows the new count",
          requestBody: { ...jsonBody(priceSchema), required: false },
          responses: {
            '200': { description: 'Booking.' },
            '409': problemResponse('NO_PENDING_CHANGE, HOLD_EXPIRED, CAPACITY_EXCEEDED.'),
            '422': problemResponse('PRICE_REQUIRED (booking priced by total).'),
          },
        },
      },
      '/api/v1/bookings/{id}/change/reject': {
        parameters: [idParameter],
        post: {
          operationId: 'rejectBookingChange',
          tags: ['bookings'],
          summary: 'Provider rejects a change request; the booking stays as it was (booking:cancel)',
          requestBody: jsonBody(cancelBookingSchema),
          responses: { '200': { description: 'Booking.' }, '409': problemResponse('NO_PENDING_CHANGE.') },
        },
      },
      '/api/v1/bookings/{id}/change/withdraw': {
        parameters: [idParameter],
        post: {
          operationId: 'withdrawBookingChange',
          tags: ['bookings'],
          summary: 'Agency takes back its change request (booking:update)',
          responses: { '200': { description: 'Booking.' }, '409': problemResponse('NO_PENDING_CHANGE.') },
        },
      },
      '/api/v1/bookings/{id}/complete': {
        parameters: [idParameter],
        post: {
          operationId: 'completeBooking',
          tags: ['bookings'],
          summary: 'Staff mark a started confirmed booking as completed (booking:complete)',
          responses: { '200': { description: 'Booking.' }, '409': problemResponse('NOT_CONFIRMED, NOT_STARTED.') },
        },
      },
      '/api/v1/bookings/{id}/no-show': {
        parameters: [idParameter],
        post: {
          operationId: 'noShowBooking',
          tags: ['bookings'],
          summary: 'Staff mark that the guests did not come (booking:complete)',
          responses: { '200': { description: 'Booking.' }, '409': problemResponse('NOT_CONFIRMED, NOT_STARTED.') },
        },
      },
      '/api/v1/bookings/{id}/history': {
        parameters: [idParameter],
        get: {
          operationId: 'getBookingHistory',
          tags: ['bookings'],
          summary: "What happened to the booking, from the caller's organization audit log (booking:read)",
          responses: { '200': { description: '`{ data: HistoryEntry[] }`.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/bookings/{id}/cancel': {
        parameters: [idParameter],
        post: {
          operationId: 'cancelBooking',
          tags: ['bookings'],
          summary: 'Cancel a booking and release seats and resources (booking:cancel)',
          requestBody: jsonBody(cancelBookingSchema),
          responses: {
            '200': { description: 'Booking.' },
            '409': problemResponse(
              'INVALID_STATE_TRANSITION (NOT_CANCELLABLE, BOOKING_ENDED, CANCELLATION_CUTOFF_PASSED for agencies).',
            ),
          },
        },
      },
      '/api/v1/bookings/{id}/confirm': {
        parameters: [idParameter],
        post: {
          operationId: 'confirmBooking',
          tags: ['bookings'],
          summary:
            "Provider accepts an agency's pending booking while its hold runs, at the price it enters (booking:update, ADR-0014)",
          requestBody: jsonBody(priceSchema),
          responses: {
            '200': { description: 'Booking.' },
            '409': problemResponse('INVALID_STATE_TRANSITION (NOT_PENDING, HOLD_EXPIRED).'),
            '422': problemResponse('PRICE_REQUIRED.'),
          },
        },
      },
      '/api/v1/bookings/{id}/reject': {
        parameters: [idParameter],
        post: {
          operationId: 'rejectBooking',
          tags: ['bookings'],
          summary: "Provider turns down an agency's pending booking with a reason (booking:cancel)",
          requestBody: jsonBody(cancelBookingSchema),
          responses: {
            '200': { description: 'Booking.' },
            '409': problemResponse('INVALID_STATE_TRANSITION (NOT_PENDING).'),
          },
        },
      },
      '/api/v1/providers': {
        get: {
          operationId: 'listProviders',
          tags: ['agency'],
          summary: 'Active service providers (agencies, availability:read; ADR-0012, no partnerships)',
          responses: { '200': { description: '`{ data: Provider[] }`.' } },
        },
      },
      '/api/v1/providers/{providerId}/activities': {
        parameters: [providerParameter],
        get: {
          operationId: 'listProviderActivities',
          tags: ['agency'],
          summary: 'A provider and its activities on sale, without prices (agencies, ADR-0014)',
          responses: { '200': { description: '`{ provider, activities }`.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/providers/{providerId}/activities/{id}': {
        parameters: [providerParameter, idParameter],
        get: {
          operationId: 'getProviderActivity',
          tags: ['agency'],
          summary: 'One activity on sale (agencies)',
          responses: { '200': { description: '`{ provider, activity }`.' }, '404': problemResponse('Not found.') },
        },
      },
      '/api/v1/providers/{providerId}/activities/{id}/availability/sessions': {
        parameters: [providerParameter, idParameter],
        get: {
          operationId: 'agencySessionAvailability',
          tags: ['agency'],
          summary: 'Open times with remaining places (agencies)',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
          ],
          responses: { '200': { description: '`{ data: SessionAvailability[] }`.' } },
        },
      },
      '/api/v1/providers/{providerId}/activities/{id}/availability/rental': {
        parameters: [providerParameter, idParameter],
        get: {
          operationId: 'agencyRentalAvailability',
          tags: ['agency'],
          summary: 'Whether a time range can be rented (agencies)',
          parameters: [
            { name: 'start', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'end', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'RentalAvailability.' } },
        },
      },
      '/api/v1/providers/{providerId}/activities/{id}/availability/slots': {
        parameters: [providerParameter, idParameter],
        get: {
          operationId: 'agencySlotAvailability',
          tags: ['agency'],
          summary: "A day's bookable start times with the resources still free (agencies; past the cut-off left out)",
          parameters: [{ name: 'date', in: 'query', required: true, schema: { type: 'string', format: 'date' } }],
          responses: { '200': { description: '`{ data: SlotAvailability[] }`.' } },
        },
      },
      '/api/v1/providers/{providerId}/bookings/quote': {
        parameters: [providerParameter],
        post: {
          operationId: 'quoteAgencyBooking',
          tags: ['agency'],
          summary: 'Price and feasibility of an agency booking now, without booking (booking:create)',
          requestBody: jsonBody(quoteSchema),
          responses: { '200': { description: 'Quote.' }, '409': problemResponse('Not bookable (see createBooking).') },
        },
      },
      '/api/v1/providers/{providerId}/bookings': {
        parameters: [providerParameter],
        post: {
          operationId: 'createAgencyBooking',
          tags: ['agency'],
          summary:
            'Agency booking request: PENDING, capacity held 24 h or until the cut-off (booking:create); optional Idempotency-Key',
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', maxLength: 100 } },
          ],
          requestBody: jsonBody(agencyBookingSchema),
          responses: {
            '201': { description: 'Booking (PENDING).' },
            '200': { description: 'Same booking (retry with the same Idempotency-Key and body).' },
            '404': problemResponse('Provider not found or not active.'),
            '409': problemResponse('See createBooking.'),
            '422': problemResponse(
              'Invalid body (agencies send no price; PARTICIPANTS_REQUIRED for bookings by resource count) or IDEMPOTENCY_KEY_REUSED.',
            ),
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
