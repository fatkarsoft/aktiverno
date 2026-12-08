# API Contract

Status: **[PROPOSED]** conventions and initial resource map. The OpenAPI 3.1 document (`/api/v1/openapi.json`) becomes the
machine-readable source of truth from Sprint 1 onward; this file keeps conventions and the endpoint overview only.

## 1. Conventions

| Topic | Convention |
|---|---|
| Base path | `/api/v1` (Better Auth endpoints under `/api/auth/*`) |
| Format | JSON, UTF-8. Field names `camelCase`. Dates ISO 8601 with offset (UTC `Z` in responses). Money `{ "amountMinor": 150000, "currency": "TRY" }`. |
| Authentication | Web: Better Auth session cookie `aktiverno.session_token` (HTTP-only, SameSite=Lax, Secure in production) via `/api/auth/*` (sign-up/email, sign-in/email, sign-out, verify-email, request-password-reset, reset-password, get-session). Mobile/external (FUTURE): `Authorization: Bearer <token>` (TD-006). |
| Tenant | Active organization from session. Optional precondition header `X-Organization-Id`: if it differs from the active organization the request fails with 412 `ORGANIZATION_CHANGED` (UI binds writes to the organization on screen). Endpoints never accept a tenant ID to choose the acting organization; IDs in paths are validated for ownership/visibility. Switching org: `POST /api/v1/me/active-organization`. |
| IDs | UUID strings. Booking also has human `reference`. |
| Validation | Request schemas (Zod proposed) generate OpenAPI schemas. Unknown fields rejected. |
| Errors | RFC 9457 `application/problem+json` (see §2). |
| Pagination | Cursor-based: `?limit=50&cursor=…` → `{ data: [...], page: { nextCursor, hasMore } }`. Max limit 100. |
| Filtering | Explicit query params per resource (`status`, `from`, `to`, `activityId`, `partnerId`…). No generic query language. |
| Sorting | `?sort=startsAt` / `?sort=-createdAt`; whitelisted fields per endpoint. |
| Idempotency | `Idempotency-Key` header **required** on booking create/modify/cancel, optional on other POSTs. Same key + same body → same response; different body → `422`; in-flight → `409`. |
| Concurrency | `ETag` / `If-Match` with resource `version` on updates of bookings and configuration resources → `412` on mismatch. |
| Rate limiting | `429` with `Retry-After`; `RateLimit-*` headers. |
| Localization | `Accept-Language: tr|en` affects `title`/`detail` and translated names; codes are stable. |
| Versioning | Additive changes within v1. Breaking changes → `/api/v2`. Deprecations announced via `Deprecation`/`Sunset` headers. |
| Visibility | Resources the caller may not see return `404`, not `403` (avoid enumeration). `403` only when visible but action not permitted. |

## 2. Error Format (RFC 9457)

```json
{
  "type": "https://aktiverno.com/problems/capacity-exceeded",
  "title": "Not enough capacity",
  "status": 409,
  "detail": "Only 2 seats are available for this session.",
  "instance": "/api/v1/bookings",
  "code": "CAPACITY_EXCEEDED",
  "requestId": "01J…",
  "errors": [{ "pointer": "/participants/0/quantity", "code": "TOO_LARGE" }]
}
```

Initial problem codes: `VALIDATION_FAILED` (400/422), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404),
`CONFLICT` (409), `CAPACITY_EXCEEDED` (409), `SESSION_NOT_BOOKABLE` (409), `CUTOFF_PASSED` (409), `PARTNERSHIP_INACTIVE` (403),
`INVALID_STATE_TRANSITION` (409), `IDEMPOTENCY_KEY_REUSED` (422), `REQUEST_IN_PROGRESS` (409), `PRECONDITION_FAILED` (412),
`CAPACITY_CONFLICT` (409, with conflicting bookings), `RATE_LIMITED` (429), `INTERNAL` (500).

## 3. Endpoint Overview (v1)

Capability column: O = operator, P = partner, A = platform admin, U = any authenticated user.

| Method & path | Purpose | Cap. | Permission |
|---|---|---|---|
| `GET /me` | `{ user, memberships[], activeOrganizationId, permissions[] }` (Sprint 3) | U | – |
| `POST /me/active-organization` | Switch active organization `{ organizationId }` → 204; non-member → 404 | U | membership |
| `GET /organizations`, `POST /organizations` | My organizations; create (caller becomes Owner, becomes active) | U | verified email |
| `GET/PATCH /organization` | Active organization profile (GET: any member, incl. own roles/permissions) | O/P | PATCH: `organization:update` |
| `GET /members`, `PATCH/DELETE /members/{id}` | Members (GET: any member; PATCH `{role}`; DELETE also = leave). Owner role only granted/changed by owners; last owner protected (409 `LAST_OWNER`) | O/P | `member:update` / `member:remove` |
| `POST /invitations`, `GET /invitations`, `DELETE /invitations/{id}` | Employee invitations (7 days; email sent by the worker via the outbox) | O/P | `member:invite` |
| `GET /me/invitations`, `GET /me/invitations/{id}`, `POST /me/invitations/{id}/accept`, `POST /me/invitations/{id}/decline` | Invitations addressed to the signed-in user's verified email (others: 404) | U | – |
| `GET /partners` | Operator: my partners | O | `partnership:read` |
| `GET /operators` | Partner: my operators | P | `partnership:read` |
| `POST /partnerships`, `POST /partnerships/{id}:accept|decline|suspend|resume|terminate` | Partnership lifecycle | O/P | `partnership:manage` |
| `PUT /partnerships/{id}/activities` | Allowed activities | O | `partnership:manage` |
| `GET/POST /activity-types`, `GET/PATCH /activity-types/{id}` | Activity types | O | `activity:manage` |
| `GET/POST /activities`, `GET/PATCH /activities/{id}`, `POST /activities/{id}:archive` | Activities incl. participant categories | O (P read via partnership) | `activity:*` |
| `PUT /activities/{id}/resource-requirements` | Replace requirements (modes PER_PARTICIPANT/PER_BOOKING/PER_GROUP, or PER_UNIT for activities booked by resource count, ADR-0011) | O | `activity:manage` |
| `PUT /activities/{id}/participant-categories`, `POST /activities/{id}/status` | Replace categories; status DRAFT/ACTIVE/ARCHIVED (activation requires readiness, 409 `NOT_READY` with `issues`) | O | `activity:manage` |
| `GET/PUT /booking-settings` | Organization default cut-offs and cancellation policy (Q-05) | O | `activity:manage` (PUT) |
| `GET/POST /resource-pools`, `GET/PATCH /resource-pools/{id}` | Pools (GET: any operator member; PATCH: name, kind, quantity, archived). Quantity of unit-tracking pools = active units | O | `resource:manage` |
| `GET/POST /resource-pools/{id}/units`, `PATCH /resource-units/{id}` | Units | O | `resource:manage` |
| `GET/POST /resource-unavailabilities`, `DELETE /resource-unavailabilities/{id}` | Maintenance/unavailability; `startsAt`/`endsAt` are wall times `YYYY-MM-DDTHH:mm` in the organization time zone; 409 `CAPACITY_CONFLICT` if more than the pool would be unavailable | O | `resource-unavailability:manage` |
| `GET/POST /schedules`, `GET/PATCH /schedules/{id}` | Recurring schedules | O | `schedule:manage` |
| `GET /sessions`, `POST /sessions`, `POST /sessions/{id}:close|reopen|cancel` | Sessions | O | `schedule:manage` |
| `GET /availability?activityId&from&to` | Remaining capacity per session | O/P | `availability:read` |
| `GET /bookings`, `GET /bookings/{id}` | List/detail (scoped to caller as operator or partner) | O/P | `booking:read` |
| `POST /bookings` | Create | O/P | `booking:create` |
| `PATCH /bookings/{id}` | Modify session/participants/guest data | O/P | `booking:update` |
| `POST /bookings/{id}:confirm|cancel|complete|no-show` | State transitions | O (cancel: O/P) | per transition |
| `PUT /bookings/{id}/unit-assignments` | Assign specific units | O | `resource:assign` |
| `GET /bookings/{id}/history` | Change history | O/P | `booking:read` |
| `POST /quotes` | Price quote for a prospective booking | O/P | `availability:read` |
| `GET/POST /price-lists`, `GET/PATCH /price-lists/{id}`, `PUT /price-lists/{id}/prices` | Pricing | O | `pricing:manage` |
| `GET /reports/bookings`, `GET /reports/occupancy`, `GET /reports/partner-sales` (+ `?format=csv`) | Reports | O/P | `report:read` |
| `GET /admin/organizations`, `PATCH /admin/organizations/{id}`, `GET /admin/audit-logs`, `PUT /admin/organizations/{id}/subscription` | Platform admin | A | platform admin |
| `GET /health/live`, `GET /health/ready` | Health checks (outside v1 auth) | – | – |

Custom actions use the `:{verb}` suffix (Google AIP style) for state transitions instead of generic PATCH of `status`.

## 4. Example: Create Booking

```http
POST /api/v1/bookings
Idempotency-Key: 6f1c0e8a-...
Content-Type: application/json

{
  "sessionId": "0192…",
  "participants": [{ "categoryId": "0192…adult", "quantity": 2 }, { "categoryId": "0192…child", "quantity": 1 }],
  "leadGuest": { "name": "Ayşe Yılmaz", "phone": "+905551112233" },
  "pickupInfo": "Hotel Lara Beach, lobby 08:30",
  "partnerReference": "AG-2026-0042",
  "notes": null
}
```

`201 Created` → booking with `status`, `reference`, `seats`, `price`, `version`; `Location` header.
`409 CAPACITY_EXCEEDED` with `availableSeats` extension when capacity is insufficient.

## 5. Events (integration contracts)

Envelope (outbox payload): `{ id, type, version, occurredAt, organizationId, aggregate: { type, id }, data }`.
Event names are past tense, versioned (`BookingCreated.v1`). Payloads contain IDs and minimal state — **no guest personal data**.

| Event | Producer | Consumers (MVP) |
|---|---|---|
| `OrganizationCreated` | organizations | subscriptions (default plan), audit |
| `MemberInvited` | organizations | notifications (email) |
| `PartnerInvited`, `PartnershipActivated`, `PartnershipSuspended`, `PartnershipTerminated` | partnerships | notifications, realtime |
| `ActivityCreated`, `ActivityUpdated` | catalog | (realtime) |
| `ResourceUnavailable`, `CapacityChanged` | reservations | realtime (availability refresh) |
| `BookingCreated`, `BookingUpdated`, `BookingConfirmed`, `BookingCancelled`, `BookingCompleted`, `BookingMarkedNoShow`, `BookingHoldExpired` | reservations | notifications, realtime |
