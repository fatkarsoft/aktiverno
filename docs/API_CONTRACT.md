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
| IDs | UUID strings. Booking also has a human `number` (integer, platform-wide sequence, ADR-0015). |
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
  "detail": "Not enough resources are free for this time.",
  "instance": "/api/v1/bookings",
  "code": "CAPACITY_EXCEEDED",
  "requestId": "01J…",
  "errors": [{ "pointer": "/participants/0/quantity", "code": "TOO_LARGE" }]
}
```

Initial problem codes: `VALIDATION_FAILED` (400/422), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404),
`CONFLICT` (409), `CAPACITY_EXCEEDED` (409), `CUTOFF_PASSED` (409), `PARTNERSHIP_INACTIVE` (403),
`INVALID_STATE_TRANSITION` (409), `IDEMPOTENCY_KEY_REUSED` (422), `REQUEST_IN_PROGRESS` (409), `PRECONDITION_FAILED` (412),
`CAPACITY_CONFLICT` (409, with conflicting bookings), `RATE_LIMITED` (429), `PAYLOAD_TOO_LARGE` (413, JSON bodies over 64 KiB), `INTERNAL` (500).

## 3. Endpoint Overview (v1)

Kind column (ADR-0012): O = provider organization (`PROVIDER`), P = agency (`AGENCY`), A = platform admin, U = any authenticated user. Wrong kind → 403 `KIND_REQUIRED`.

| Method & path | Purpose | Cap. | Permission |
|---|---|---|---|
| `GET /me` | `{ user, memberships[], activeOrganizationId, permissions[] }` (Sprint 3) | U | – |
| `POST /me/active-organization` | Switch active organization `{ organizationId }` → 204; non-member → 404 | U | membership |
| `POST /me/devices` | Mobile app (ADR-0017): register this phone for push `{ token: ExponentPushToken[…], platform: ios\|android }` → 204, bound to the current session (same token again: moved/updated); other tokens → 422 | U | signed in |
| `DELETE /me/devices` | Stop push to the phone of the current session → 204 (signing out does the same) | U | signed in |
| `GET /organizations` | My organizations (created by the platform admin, ADR-0012) | U | – |
| `GET/PATCH /organization` | Active organization profile (GET: any member, incl. own roles/permissions); PATCH cannot change `kind` (422) | O/P | PATCH: `organization:update` |
| `GET /organization/support-accesses?[cursor][&limit]` | Who from Aktiverno opened support access, when and why, newest first, paged `{data, nextCursor}` (ADR-0013, S11) | O/P | `audit:read` |
| `GET /members`, `PATCH/DELETE /members/{id}` | Members (GET: any member; PATCH `{role}`; DELETE also = leave). Owner role only granted/changed by owners; last owner protected (409 `LAST_OWNER`) | O/P | `member:update` / `member:remove` |
| `GET /members`, `POST /members` | Members (with `passwordSet`); add `{name, email, role}` → `{member, setPasswordLink}` (new addresses only: 409 `ALREADY_MEMBER` / `EMAIL_IN_USE`) | O/P | GET: any member; POST: `member:invite` |
| `POST /members/{id}/set-password-link` | New set-password link while the member has no password (409 `PASSWORD_ALREADY_SET`) | O/P | `member:invite` |
| `GET /dashboard` | Start page summary (S10): providers — today's bookings, people/units, confirmed total, pending decisions, next bookings, 7-day counts; agencies — upcoming (7 days), waiting for providers, next bookings, 7-day counts | O/P | `booking:read` |
| `GET /bookings/search?q=` | Top bar quick search by exact booking number (`1042`/`#1042`) or guest name (contains), any date, newest start first, at most 8 | O/P | `booking:read` |
| `GET /bookings/attention` | Top bar bell: `{ count, items }` — providers: pending requests and change requests waiting for their decision; agencies: their requests waiting for providers | O/P | `booking:read` |
| `GET /bookings/parties` | Filter options (S10): agencies a provider has bookings from / providers an agency booked with | O/P | `booking:read` |
| `POST /api/realtime/auth` `{ socket_id, channel_name }` | Sign a private Pubb channel subscription (S9, ADR-0010): own organization channel, or a provider's availability channel (its staff / any agency); 403 otherwise; 503 when realtime is off | O/P | session |
| `GET /providers`, `GET /providers/{providerId}/activities[/{id}]` | Agency: all active providers; a provider's activities on sale, without prices (S7; ADR-0012, ADR-0014) | P | `availability:read` |
| `GET /providers/{providerId}/activities/{id}/availability/slots?date[&bookingId]` | Agency availability: the day's start times with free resources (past the cut-off left out); `bookingId` = one of its own bookings being edited (its resources count as free); no booking details (ADR-0016) | P | `availability:read` |
| `POST /providers/{providerId}/bookings`, `POST /providers/{providerId}/bookings/quote` | Agency booking request: `PENDING`, capacity held 24 h or until the cut-off; no price (ADR-0014); body `{activityId, start, units, participants, guest…}` (ADR-0016); optional `Idempotency-Key` (namespaced per agency); 404 if the provider is not active (S7) | P | `booking:create` |
| `GET/POST /activity-types`, `GET/PATCH /activity-types/{id}` | Activity types | O | `activity:manage` |
| `GET/POST /activities`, `GET/PATCH /activities/{id}` | Activities (ADR-0016): create `{type, name}` (daily 09:00–18:00, 60 min); edit `{type?, name?, description?, durationMinutes? (5–1440), openingHours?}`; GET one → `{activity, pool, readiness}` | O | `activity:*` |
| `PUT /activities/{id}/pool` `{poolId \| null}` | The pool the activity sells (one resource per booked unit); 404 foreign pool, 409 `POOL_ARCHIVED`, 409 `NOT_READY` when an active activity would lose it | O | `activity:manage` |
| `POST /activities/{id}/status` | Status DRAFT/ACTIVE/ARCHIVED (activation requires readiness, 409 `NOT_READY` with `issues`: `NAME_MISSING`, `OPENING_HOURS_MISSING`, `POOL_MISSING`) | O | `activity:manage` |
| `GET/PUT /booking-settings` | Organization default cut-offs and cancellation policy (Q-05) | O | `activity:manage` (PUT) |
| `GET /agencies` | Active agencies `{data: [{id, name}]}` for price definitions | O | `activity:read` |
| `GET/PUT /agency-prices`, `DELETE /agency-prices/{id}` | Price definitions (ADR-0018): list `{data}`; set `{agencyId, activityId, unitPriceMinor}` (replaces the pair's price; 404 unknown activity or agency). Provider booking views carry `suggestedUnitPriceMinor` on pending agency requests | O | GET `activity:read`; PUT/DELETE `pricing:manage` |
| `GET/POST /resource-pools`, `GET/PATCH /resource-pools/{id}` | Pools (GET: any operator member; PATCH: name, kind, quantity, archived). Quantity of unit-tracking pools = active units | O | `resource:manage` |
| `GET/POST /resource-pools/{id}/units`, `PATCH /resource-units/{id}` | Units | O | `resource:manage` |
| `GET/POST /resource-unavailabilities`, `DELETE /resource-unavailabilities/{id}` | Maintenance/unavailability; `startsAt`/`endsAt` are wall times `YYYY-MM-DDTHH:mm` in the organization time zone; 409 `CAPACITY_CONFLICT` if more than the pool would be unavailable | O | `resource-unavailability:manage` |
| `GET /activities/{id}/availability/slots?date[&bookingId]` | The day's start times (opening hours stepped by the duration) with `remaining` resources of the pool, `bookable` and `reason` (`NOT_ACTIVE`, `NO_POOL`, `CUTOFF_PASSED`, `BEYOND_HORIZON`, `FULL`); 422 for a non-calendar date (ADR-0015/0016) | O | `activity:read` |
| `GET /bookings?from&to[&status][&activeOnly][&needsDecision][&activityId][&partyId][&q][&limit][&cursor]`, `GET /bookings/{id}` | List (`{ data, nextCursor }`, 50 per page, max 200) / detail: the provider's bookings incl. agency requests, or an agency's own bookings at any provider; others → 404 (S6/S7) | O/P | `booking:read` |
| `POST /bookings`, `POST /bookings/quote` | Create a confirmed booking (provider staff; optional `Idempotency-Key`) `{activityId, start, units, participants, guest…}`, the end follows from the duration (ADR-0016), at the entered price `{unitPriceMinor?, totalMinor?}` (one required, 422 `PRICE_REQUIRED`; ADR-0014); quote `{activityId, start, units}` = feasibility without a price → `{start, end, units}`. optional `end` must match (409 `SLOT_CHANGED`). 422 `NOT_A_START_TIME`, `BEYOND_HORIZON`; 409 `CAPACITY_EXCEEDED`, `CUTOFF_PASSED`, `CONFLICT` (`ACTIVITY_NOT_ACTIVE`, `NO_POOL`) | O | `booking:create` |
| `POST /bookings/{id}/cancel` | Cancel `{reason}`; releases its allocations (S6). Agencies: own bookings, pending until the start, confirmed until the cancellation cut-off (409 `CANCELLATION_CUTOFF_PASSED`) (S7) | O/P | `booking:cancel` |
| `POST /bookings/{id}/confirm` `{unitPriceMinor?, totalMinor?}`, `POST /bookings/{id}/reject` `{reason}` | Provider decides on a pending agency booking; confirming needs the price (422 `PRICE_REQUIRED`, ADR-0014); 409 `NOT_PENDING`, `HOLD_EXPIRED` (S7) | O | `booking:update` / `booking:cancel` |
| `PATCH /bookings/{id}` | Modify (S8): guest details and people (bookings priced per person before ADR-0015: 422 `PARTICIPANTS_BILLED`); a new `start` (+ optional `end` check; with an unchanged start it must equal the saved end, 409 `SLOT_CHANGED`; `end` without `start` → 422 `START_REQUIRED`; the saved start or count sent again is no change) and/or `units` applied at once — a count alone keeps the booking's interval by staff and on pending requests, or filed as a change request for an agency's confirmed booking; staff may send a new price (agencies 403; pending requests 409 `PRICE_ON_CONFIRM`), otherwise a price per unit follows the new count and a typed total stays (ADR-0014); `expectedVersion` → 412 `VERSION_MISMATCH`; 409 `CHANGE_PENDING`, `MODIFICATION_CUTOFF_PASSED`, `BOOKING_STARTED`, `CAPACITY_EXCEEDED` | O/P | `booking:update` |
| `POST /bookings/{id}/quote-change` | Feasibility of a new slot for this booking, no price (S8, ADR-0014) | O/P | `booking:update` |
| `POST /bookings/{id}/change/approve` `[{unitPriceMinor?, totalMinor?}]`, `…/change/reject` `{reason}`, `…/change/withdraw` | Decide / withdraw an agency's change request (S8); approve without a price applies the price per unit to the new count, a booking priced by total needs one (422 `PRICE_REQUIRED`, ADR-0014); 409 `NO_PENDING_CHANGE`, `HOLD_EXPIRED` | O (withdraw: P) | `booking:update` / `booking:cancel` |
| `POST /bookings/{id}/complete`, `POST /bookings/{id}/no-show` | Staff mark a started confirmed booking (S8); 409 `NOT_STARTED`, `NOT_CONFIRMED` | O | `booking:complete` |
| `PUT /bookings/{id}/unit-assignments` | Assign specific units | O | `resource:assign` |
| `GET /bookings/{id}/history` | What happened to the booking, from the caller's organization audit log (S8) | O/P | `booking:read` |
| `GET /reports/bookings?from&to[&groupBy=day\|month\|activity\|party\|staff][&format=csv]` | Bookings and revenue by activity day (≤ 366 days): confirmed = expected, completed = realized; pending/cancelled/no-show counted only; `party` = agency (providers) / provider (agencies); `staff` = who entered (providers: agency entries as one group) (S12) | O/P | `report:read`; `report:read-own` → own entries (`ownOnly: true`) |
| `GET /reports/bookings/export?from&to` | Every booking of the period as CSV (UTF-8 BOM, `;`, decimal comma; formula cells defused; ≤ 20 000 rows, else 422 `TOO_MANY_ROWS`); audited `report.bookings_exported` | O/P | as above |
| `GET /reports/occupancy?from&to` | Resource pools: daily peak, used days, average peak rate, resource-hours (capacity is the pool, ADR-0016); ≤ 92 days | O | `report:read` |
| `GET /admin/organizations`, `POST /admin/organizations` | List; create organization/agency with first user `{…profile, kind, owner: {name, email}}` → `{organizationId, owner, setPasswordLink}` (ADR-0012) | A | platform admin (others 404) |
| `GET /admin/organizations/{id}`, `PATCH /admin/organizations/{id}` | Profile + members; suspend/reactivate `{status}` | A | platform admin |
| `POST /admin/organizations/{id}/members/{memberId}/set-password-link` | New set-password link for a member without password | A | platform admin |
| `GET /admin/users?[q][&status][&cursor]`, `GET/PATCH /admin/users/{id}` | Every account with memberships; detail with open sessions and last activity; `{blocked}` blocks (sessions end, sign-in refused `ACCOUNT_DISABLED`) or unblocks; platform admin accounts 409 `PLATFORM_ADMIN_ACCOUNT` (S11) | A | platform admin (reads audited) |
| `DELETE /admin/users/{id}/sessions`, `POST /admin/users/{id}/set-password-link` | Sign out everywhere → `{sessionsRevoked}`; new set-password link (409 `PASSWORD_ALREADY_SET`) | A | platform admin |
| `GET /admin/audit?[organizationId][&actorUserId][&actorType][&action][&targetType][&targetId][&from][&to][&views][&cursor]` | Audit log, newest first; `action` exact or prefix ending in `.`/`_`; admin page views hidden unless `views=true` (S11) | A | platform admin (read audited) |
| `GET/POST/DELETE /admin/organizations/{id}/support-access` | Support access (ADR-0013): `{mine, recent}`; open `{reason ≥10, minutes 30\|60\|120}` → 201 (409 `SUPPORT_ACCESS_ACTIVE`); end → 204 | A | platform admin |
| `GET /admin/organizations/{id}/support/bookings`, `GET …/support/bookings/{bookingId}` | Bookings (same query as `GET /bookings`) and one booking `{booking, history}` under an open support access; 403 `SUPPORT_ACCESS_REQUIRED` otherwise | A | open support access (every read audited) |
| `PUT /admin/organizations/{id}/subscription` | Subscriptions/plans (deferred by the owner) | A | platform admin |
| `GET /health/live`, `GET /health/ready` | Health checks (outside v1 auth) | – | – |

Custom actions use the `:{verb}` suffix (Google AIP style) for state transitions instead of generic PATCH of `status`.

## 4. Example: Create Booking

```http
POST /api/v1/bookings
Idempotency-Key: 6f1c0e8a-...
Content-Type: application/json

{
  "activityId": "0192…",
  "start": "2026-12-15T13:00",
  "units": 3,
  "participants": 5,
  "leadGuestName": "Ayşe Yılmaz",
  "leadGuestPhone": "0555 111 22 33",
  "hasTransfer": true,
  "pickupPlace": "Hotel Lara Beach, lobby",
  "notes": "Two children",
  "unitPriceMinor": 150000
}
```

`201 Created` → booking with `status`, `number`, `start`, `end`, `units`, `participants`, `totalMinor`, `version`.
`409 CAPACITY_EXCEEDED` with `needed` and `free` extensions when the pool has too few resources free.

## 5. Events (integration contracts)

Envelope (outbox payload): `{ id, type, version, occurredAt, organizationId, aggregate: { type, id }, data }`.
Event names are past tense, versioned (`BookingCreated.v1`). Payloads contain IDs and minimal state — **no guest personal data**.

| Event | Producer | Consumers (MVP) |
|---|---|---|
| `OrganizationCreated` | organizations | subscriptions (default plan), audit |
| `ActivityCreated`, `ActivityUpdated` | catalog | (realtime) |
| `ResourceUnavailable`, `CapacityChanged` | reservations | realtime (availability refresh) |
| `BookingCreated`, `BookingUpdated`, `BookingConfirmed`, `BookingCancelled`, `BookingCompleted`, `BookingMarkedNoShow`, `BookingHoldExpired` | reservations | notifications, realtime |
| `booking.realtime` `{ bookingId, action }` (implemented S9) | reservations (every booking action) | worker → Pubb `booking.changed` / `availability.changed` |
| `booking.notify` `{ bookingId, action, audience, actorUserId, changeId }` (implemented S9) | reservations (agency bookings: agency actions → provider, provider/system actions → agency) | worker → Turkish emails |
