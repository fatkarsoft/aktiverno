# Tasks

Statuses: `TODO`, `IN_PROGRESS`, `BLOCKED`, `IN_REVIEW`, `DONE`. Priority: P0 (critical) – P3.
Only tasks of an owner-approved sprint may be started. Detailed tasks exist for S0–S2; later sprints are broken down when they start.

## Sprint 0 — Product Analysis & Architecture (Phase 0)

| ID | Description | Priority | Depends | Status |
|---|---|---|---|---|
| SPR-000-T001 | Inspect repository, Git state and environment | P0 | – | DONE |
| SPR-000-T002 | Create agent instructions (AGENTS.md, CLAUDE.md, README.md) | P0 | T001 | DONE |
| SPR-000-T003 | Product, functional requirements, business rules, open questions | P0 | T001 | IN_REVIEW |
| SPR-000-T004 | Architecture, module boundaries, Mermaid diagrams | P0 | T003 | IN_REVIEW |
| SPR-000-T005 | Database design + ERD + overbooking strategy | P0 | T004 | IN_REVIEW |
| SPR-000-T006 | API contract conventions + endpoint map + events | P1 | T004 | IN_REVIEW |
| SPR-000-T007 | Security, UI, testing, deployment docs | P1 | T004 | IN_REVIEW |
| SPR-000-T008 | Technology decisions + realtime provider verification (Pubb confirmed, ADR-0010) + Inkspect evaluation | P0 | – | IN_REVIEW |
| SPR-000-T009 | ADRs 0001–0009 | P1 | T004 | IN_REVIEW |
| SPR-000-T010 | Roadmap, task breakdown, PROJECT_STATE, HANDOFF | P0 | all | IN_REVIEW |
| SPR-000-T011 | Owner review: answer open questions (BUSINESS_RULES §9, TD-009/014/020/031/032), approve/adjust ADRs | P0 | T003–T010 | TODO (owner) |
| SPR-000-T012 | Initial commit of Phase 0 docs (local) and push to GitHub | P1 | owner approval | DONE (`851ed17`, 2026-12-08) |

Acceptance criteria (T003–T010): all files listed in AGENTS/README exist; decisions labeled approved/proposed/pending/assumption/future;
Mermaid diagrams syntactically valid; no application code, dependencies or migrations added. Verification: owner review.
T003–T010 move to DONE when the owner approves Phase 0 (T011).

---

## Sprint 1 — Engineering Foundation (merged 2026-12-08, PR #2 → `main` `101d247`)

`DONE` = acceptance criteria verified and merged. All Sprint 1 tasks verified (Docker setup by CI job `docker`, PR #3: services healthy, image ready with database + redis up, healthy, SIGTERM exit 143, not OOM-killed).

| ID | Description | Status | Verification (agent cloud sandbox, 2026-12-08) |
|---|---|---|---|
| SPR-001-T001 | Next.js 16.5 app, TS 6 strict, pnpm, `output: "standalone"` | DONE | `pnpm typecheck` ✓, `pnpm build` ✓ |
| SPR-001-T002 | ESLint 10 + Next config, Prettier, dependency-cruiser boundary rules, raw-SQL lint rule | DONE | lint/format/depcruise ✓; deliberate violations (4 boundary rules + `$queryRawUnsafe`) failed as expected, fixtures removed |
| SPR-001-T003 | `docker-compose.yml`: PostgreSQL 17, Redis 8, Mailpit, 127.0.0.1 ports, healthchecks; `.env.example` | DONE | Verified by CI job `docker` (compose up --wait, app ready with database + redis up) |
| SPR-001-T004 | Prisma 7.10 config (multi-file schema, no dotenv), `pg` adapter client, transaction helper, baseline migration (`btree_gist`) | DONE | `prisma generate` ✓, `prisma migrate deploy` ✓ (PostgreSQL 16 in sandbox) |
| SPR-001-T005 | Shared kernel: AppError, RFC 9457 mapper, Money, UUIDv7, RequestContext/locale, request ID, pagination, env validation | DONE | unit tests ✓ |
| SPR-001-T006 | Pino logger with redaction; `/api/health/live`, `/api/health/ready` | DONE | unit + integration tests ✓; standalone server smoke test ✓ (200s, SIGTERM stop) |
| SPR-001-T007 | Vitest projects `unit` / `integration`; integration resets `*_test` DB and applies migrations | DONE | `pnpm test` 61 ✓, `pnpm test:integration` 9 ✓; CI on PR #2 ✓ |
| SPR-001-T008 | Multi-stage Dockerfile (node:24-alpine, non-root, healthcheck), `.dockerignore` | DONE | Verified by CI job `docker` (build, non-root, ready, healthy, graceful stop) |
| SPR-001-T009 | GitHub Actions CI (PostgreSQL 17 service): install → generate → typecheck → lint → format → depcruise → unit → migrate deploy → integration → build | DONE | First run on PR #2 (`5374df1`) ✓ |
| SPR-001-T010 | OpenAPI 3.1 document from Zod at `/api/v1/openapi.json` | DONE | unit + route tests ✓ (structural checks; no external validator) |

Deferred: worker entrypoint placeholder (T008) → Sprint 3 together with the outbox (no empty scaffolding).

### SPR-001-T011 — Inkspect AI pull request review
- P1 · Depends: TD-031 owner inputs, first push approval · DONE (2026-12-08; local review succeeded on PR #1 at `7e3282e`)
- Description: Run Inkspect locally with Docker Desktop following its installation guide, exposed via a tunnel for the public HTTPS origin and GitHub webhook (TD-031); create and install the GitHub App on
  `fatkarsoft/aktiverno`; configure webhook, models and budget; add repository review guidance (point it at `AGENTS.md` rules: tenant isolation,
  raw SQL safety, capacity locking, module boundaries) if Inkspect supports repository-level instructions.
- Acceptance: a test PR receives an Inkspect review; credentials stored only on the Inkspect host (never in this repo); setup notes in `docs/DEPLOYMENT.md`.
- Verification: link to the reviewed test PR recorded in HANDOFF.md.

---

## Sprint 9 — Realtime (pre-registered)

### SPR-009-T001 — Pubb integration (announcements channel + private org channels)
- Priority: P1 · Depends: S1 (app scaffold), S3 (auth/org) · Status: TODO
- Description: Integrate `@pubb/sdk` (verify exact version on npm at install time; `@pubb/sdk/server` is an import path of the same package) per ADR-0010.
  Server: `RealtimePublisher` adapter reading `PUBB_APP_SECRET` from server env; platform-admin announcement use case publishing `message.sent` on public
  `notifications`; outbox-driven publishing to `private-org-{id}`; `/api/realtime/auth`. Client: one connection per tab created after mount (never during SSR),
  no duplicate connections, close + cancel reconnect timers on unmount, resubscribe on reconnect, show connection status and received announcements;
  malformed payloads caught.
- Acceptance: unit tests for adapter (HTTP contract, non-2xx handling, idempotency key) and payload parsing; a publish from trusted server code with the
  real app secret returns 202 and the message appears on `notifications` in Pubb's Live console (messages sent from the Live console do not count);
  private channel auth rejects non-members (API test).
- Verification: record the 202 result and Live console observation in HANDOFF.md. Owner sets `PUBB_APP_SECRET` locally.

---

## Sprint 2 — Identity (started 2026-12-08)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-002-T001 | Spike: Better Auth 1.7.30 organization plugin + access control (ADR-0008) | DONE | `tests/spikes/better-auth-organization.test.ts` ✓; findings in ADR-0008 |
| SPR-002-T002 | Email/password sign-up, sign-in, sign-out, secure session cookies | DONE | `tests/integration/auth.int.test.ts` ✓ |
| SPR-002-T003 | Email verification and password reset via SMTP (Mailpit in dev), tr/en emails, background sending | DONE | integration + unit tests ✓ |
| SPR-002-T004 | Auth rate limiting: per IP + per hashed email, Redis (atomic) with in-process fallback | DONE | `tests/integration/rate-limit.int.test.ts` ✓ (real Redis; concurrency; Redis down) |
| SPR-002-T005 | i18n + app shell with Untitled UI, light/dark mode | DONE | next-intl (TD-012), cookie locale; catalog parity test ✓; browser run ✓ |
| SPR-002-T006 | Auth screens (tr/en) | DONE | error mapping + safe redirect unit tests ✓; browser run of all flows ✓ |
| SPR-002-T007 | Identity module, `authenticate()` request context, `GET /api/v1/me`, route error wrapper | DONE | integration tests ✓ |
| SPR-002-T008 | Tests: auth API, enumeration safety, CSRF/open redirect, SMTP outage, admin flag, rate limits | DONE | ✓ |

Sprint 2 closed 2026-12-08 (PRs #4, #5, #6).

---

## Sprint 3 — Organizations, permissions, tenancy (started 2026-12-08)

Owner decisions (2026-12-08): organizations choose OPERATOR/PARTNER themselves (Q-11); predefined roles only (Q-07); no subscriptions yet (Q-12).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-003-T001 | Schema: Better Auth organization plugin tables, `organization_profile` (capabilities CHECK), `audit_log`; plugin enabled, its HTTP endpoints closed | DONE | migration `…_organizations` ✓; integration test: plugin endpoints 404 |
| SPR-003-T002 | Code-defined permissions + predefined roles (BUSINESS_RULES §2), capability rule (BR-ROL-02), `authorize()` | DONE | `permissions.test.ts` ✓ |
| SPR-003-T003 | API: `POST/GET /organizations`, `GET/PATCH /organization`, `POST /me/active-organization`, `/me` with memberships/permissions; same-origin check for `/api/v1` writes | DONE | `organizations.int.test.ts` ✓ (8 tests) |
| SPR-003-T004 | Tenant isolation tests (foreign org cannot be activated/read/changed, even with a tampered session row) | DONE | ✓ |
| SPR-003-T005 | Audit log for organization create/update (diff, no secrets) | DONE | ✓ |
| SPR-003-T006 | UI: onboarding (create organization), organization switcher, organization settings (read-only without permission) | DONE | browser run ✓ |
| SPR-003-T007 | Members and invitations (invite by email with role, accept, change role, remove; last owner protected) + team page | DONE | `members.int.test.ts` ✓ (incl. concurrent owner demotion); `membership-rules.test.ts` ✓; browser run ✓ |
| SPR-003-T008 | Transactional outbox + worker skeleton (invitation emails) | DONE | outbox dispatch/retry tests ✓; worker bundle runs (`pnpm worker`, CI image check) |

Sprint 3 closed 2026-12-08 (PRs #7, #8).

---

## Sprint 4 — Operator setup: resources + catalog (started 2026-12-08)

Owner decisions (2026-12-08): two booking modes per activity — sessions and customer-chosen time-range rentals; booking unit per
activity — participants or resources (ADR-0011); no branches in MVP (Q-08); cancellation policy recorded only (Q-06); cut-offs
configurable in the UI with organization defaults and per-activity overrides (Q-05).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-004-T001 | Resource pools (quantity or tracked units), units, unavailability windows; capacity never exceeded by unavailability; screens | DONE | `resources.int.test.ts` ✓ (7 incl. concurrency, tenant isolation); `capacity.test.ts`, `zoned-time.test.ts` ✓; browser run ✓ |
| SPR-004-T002 | Activities: booking mode (SESSION/RENTAL) + unit (PARTICIPANT/RESOURCE), durations/buffers, rental rules, participant categories, resource requirements, policies; organization default cut-offs; screens | DONE (PR #10) | `activities.int.test.ts` ✓ (5); `activity.test.ts` ✓; browser run ✓ |

---

## Sprint 4b — Model correction (ADR-0012, owner 2026-12-08)

Owner decisions: tenants are **Organizasyon** (provider) or **Acente** (agency); no public sign-up — the Aktiverno administration
creates tenants; agencies see all providers; every agency booking is approved by the provider; Turkish only, Europe/Istanbul, TRY;
one organization per user for now (model stays multi-organization).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-004B-T001 | Organization kinds (`PROVIDER`/`AGENCY`) replace capabilities; partnerships and `partnership:*` removed; Turkish-only (English catalogue, switcher, per-org locale/time zone/currency removed; `{tr,en}` texts → text); forms and labels | DONE (PR #11) | `pnpm check` ✓; `pnpm test:integration` ✓ (63); `pnpm build` ✓; browser run ✓ |
| SPR-004B-T002 | Disable sign-up and self-service onboarding; super admin bootstrap (CLI); `/admin` panel: create organization/agency + first user with set-password link, suspend; owners add staff with set-password links; hide organization switcher | DONE (PR #12) | `pnpm check` ✓ (129 unit); `pnpm test:integration` ✓ (63, incl. set-password links, admin API, member adds, concurrency); `pnpm build` ✓; CLI + browser run ✓ |
| SPR-004B-T003 | Follow-ups from PR #10/#11/#12 reviews: audit platform-admin reads (list/detail, actor `PLATFORM_ADMIN`); kind checked before permission (`authorizeForKind`, consistent `KIND_REQUIRED`); participant min ≤ max (422 `MIN_ABOVE_MAX`); several opening ranges per weekday in the editor; requirements on archived pools refused (409 `POOL_ARCHIVED`); agency notice instead of 404 on provider pages; next-themes script warning | DONE (PR #13) | `pnpm check` ✓ (130 unit); `pnpm test:integration` ✓ (64); `pnpm build` ✓; browser run ✓ |

---

## Sprint 5 — Sessions, availability, base prices (started 2026-12-08)

Owner decisions (2026-12-08): booking horizon 3 months; several dated session plans per activity; prices entered by the provider
(default price + optional dated prices); one price for all agencies for now.

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-005-T001 | Session plans (schedules) and sessions: generation for 90 days, hourly roll-forward in the worker, stand-alone sessions, close/reopen/cancel, cap; duration changes move future sessions; sessions page | DONE (PR #14) | `sessions.int.test.ts` ✓ (7 incl. concurrency, tenant isolation); `schedule.test.ts` ✓; browser run ✓ |
| SPR-005-T002 | Availability: remaining people/resources per session (cap, booked seats, pools − unavailability over the occupied range) and rental range checks (opening ranges, duration, step, cut-off, horizon); rental check on the activity page, remaining places on the sessions page. PR #14 P2s: plans reconciled together (shared sessions kept), OpenAPI query parameters | DONE (PR #15) | `availability.test.ts` ✓; `availability.int.test.ts` ✓ (3); `sessions.int.test.ts` ✓ (8); browser run ✓ |
| SPR-005-T003 | Base prices: default + seasons per participant category (by code) or per resource, TRY minor units, `priceOn` for bookings; prices section in the activity editor. PR #15 P2s: 00:00 ends only on the following day; rental check result cleared on edit | DONE (PR #16, follow-up #17: real calendar dates, undated seasons refused in the form) | `pricing.test.ts` ✓; `prices-form.test.ts` ✓; `prices.int.test.ts` ✓ (4); browser run ✓ |

---

## Sprint 6 — Booking engine (started 2026-12-08)

Owner decisions (2026-12-08): agency bookings hold capacity for 24 h until approved; lead guest name + phone required; the
provider's own bookings (phone/walk-in) are confirmed at once; list price snapshot, staff may set a manual total (audited).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-006-T001 | Booking, lines, allocations; direct booking under activity share lock → session lock → pool locks; price snapshot + manual total; idempotency; cancel releases; allocations in availability and capacity-reduction checks; quote | DONE (PR #19) | `booking.test.ts` ✓; `bookings.int.test.ts` ✓ (8, incl. concurrency: pool, session cap, overlapping rentals, idempotent retries); full suite ✓ (87) |
| SPR-006-T002 | Randevular screens: list by week, new booking (time picker with remaining places, live price, guest), detail with cancel | DONE (PR #19) | browser run ✓ |


## Sprint 7 — Agency booking (started 2026-12-09)

Owner decision (2026-12-09): no partnerships for now — every agency sees every active provider (ADR-0012 confirmed).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-007-T001 | Agency browse (providers, activities on sale, availability), PENDING bookings with 24 h hold, provider confirm/reject, agency cancel with cut-off, hold expiry job, audit in both organizations, bookings pagination (P2 from S6) | DONE (PR #21) | `booking.test.ts` ✓; `agency-bookings.int.test.ts` ✓ (6, incl. concurrency across agencies, isolation, expiry, suspended provider); full suite ✓ (96) |
| SPR-007-T002 | Agency screens (Organizasyonlar, provider page, booking request, my bookings), provider pending start page + confirm/reject, status filters | DONE (PR #21) | browser run ✓ |
| SPR-007-T003 | `pnpm db:seed`: local test accounts (password = email) and sample activities | DONE (PR #21) | seed run twice ✓ |


## Sprint 8 — Booking lifecycle (started 2026-12-09)

Owner decisions (2026-12-09): an agency's change of a confirmed booking goes back to the provider for approval (rejected → the
booking stays as it was); the price is recalculated on changes; only staff mark completed / no-show (no automatic completion);
specific unit assignment is not needed for now.

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-008-T001 | Modify (staff: release + re-plan in one transaction; agency: pending applied, confirmed → change request holding only the difference), change approve/reject/withdraw/expiry, complete/no-show, history, `expectedVersion`, quote for changes, `needsDecision` filter | DONE (PR #22, #23) | `booking-lifecycle.int.test.ts` ✓ (7, incl. concurrent moves into one session); full suite ✓ (104) |
| SPR-008-T002 | Edit page (same form), change request panel with decisions, complete/no-show buttons, history list, "Onay bekleyen" from today incl. change requests (P2 from PR #21) | DONE (PR #22, #23) | browser run ✓ |


## Sprint 9 — Notifications & realtime refresh (started 2026-12-09)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-009-T001 | Booking outbox events (`booking.realtime`, `booking.notify`) in the booking transaction; worker handlers: Turkish emails to the other party (members with `booking:update`, actor excluded, no guest data), Pubb publish with idempotency keys | DONE (PR #24, #25) | `booking-emails.test.ts` ✓, `realtime.test.ts` ✓, `notifications.int.test.ts` ✓ |
| SPR-009-T002 | `/api/realtime/auth` (own organization channel, provider availability channel for staff / agencies), client connection (live only after subscription success), page refresh, live availability in the booking form, polling fallback | DONE (PR #24, #25; live path verified by the owner 2026-12-09) | `notifications.int.test.ts` ✓; browser smoke (fallback, no console errors) ✓; live Pubb not testable in the sandbox |


## Sprint 10 — Dashboards & calendar (started 2026-12-09)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-010-T001 | `GET /dashboard` (provider: today + sessions occupancy + next + week; agency: upcoming + waiting + next + week), `GET /bookings/parties`, list filters `partyId` / `q` | DONE | `dashboard.int.test.ts` ✓ (PR #27/#28) |
| SPR-010-T002 | Start pages, Takvim (week grid, TD-015), filter bar on Randevular and Takvim | DONE | browser run ✓ (both kinds, no console errors) |

## Sprint 11 — Platform administration (started 2026-12-09; subscriptions/plans deferred by the owner)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-011-T001 | Admin user management: list/search users, detail (memberships, sessions), block/unblock (sessions revoked, sign-in refused), revoke sessions, set-password link; audited | DONE | `platform-admin.int.test.ts` ✓; browser run ✓ (PR #32) |
| SPR-011-T002 | Platform audit viewer `/admin/audit` (filters, cursor pagination; organization detail links to it); reads audited; admin page views hidden by default | DONE | `platform-admin.int.test.ts` ✓; browser run ✓ (PR #32) |
| SPR-011-T003 | Support access (Q-13, ADR-0013): reason + time limit, read-only booking list/detail of one organization, every read audited; owners see support accesses | DONE | `platform-admin.int.test.ts` ✓; browser run ✓ (PR #32) |
| SPR-011-T004 | Subscriptions/plans (FR-ADM-02) | DEFERRED | owner 2026-12-09: later |

## Sprint 12 — Reporting (started 2026-12-09)

Owner decisions (2026-12-09): revenue on the activity day; confirmed bookings are "expected", completed ones "realized"
(pending, cancelled and no-show are counted but not in revenue); occupancy both by time-slot capacity and by resources;
breakdowns by day/month, activity, agency (providers) / provider (agencies) and staff (who entered).

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-012-T001 | Booking/revenue report `GET /reports/bookings` (groupBy day, month, activity, party, staff; `report:read` all, `report:read-own` own entries) | DONE | `reports.int.test.ts` ✓ (PR #34) |
| SPR-012-T002 | Occupancy report `GET /reports/occupancy` (providers): time-slot capacity by day/activity, resource pools (daily peak, used days, resource-hours) | DONE | `reports.int.test.ts` ✓ (PR #34) |
| SPR-012-T003 | CSV export (report table and booking list; Excel-friendly; export audited) | DONE | `csv.test.ts`, `reports.int.test.ts` ✓ (PR #34) |
| SPR-012-T004 | Raporlar screen (period presets, KPI cards, bars, tables, downloads), navigation by permission | DONE | browser run ✓ (provider, agency; 1440/390) (PR #34) |
| SPR-012-T005 | Admin overview (FR-RPT-03): active organizations/agencies, active users, bookings and amount of the last 30 days | DONE | `reports.int.test.ts` ✓; browser run ✓ (PR #34; active-user metric fixed in the follow-up) |

## Pricing change (owner request 2026-12-09, ADR-0014)

Owner: agencies see no price when booking; providers give different prices to agencies and individual customers (and
per agency) and enter the price themselves per booking; ATV-style activities are priced per vehicle and need both the
people and the vehicle count. Decisions: agency sees the price after confirmation; price lists removed; price required
to confirm; no rule between people and vehicles.

| ID | Description | Status | Verification |
|---|---|---|---|
| PRC-T001 | Remove price lists (table, API, editor); booking price entered by the provider (per unit and/or total) | DONE | integration suite ✓ (PR #38) |
| PRC-T002 | Agency requests without a price; confirmation and change approval take the provider's price | DONE | `agency-bookings`, `booking-lifecycle` ✓ |
| PRC-T003 | People count required for bookings by resource count | DONE | `bookings.int.test.ts` ✓ |
| PRC-T004 | Screens: new booking, booking detail (price panel), edit, provider catalogue, lists | DONE | browser run ✓ |

## Simplification (owner request 2026-12-10, ADR-0015)

Owner: every activity is booked by vehicle (resource) count; the booking party also gives the people count; no choice
between sessions and free rentals or between people and vehicles; a day's free start times are shown from today on and
count vehicles already taken (5 ATVs, 3 booked at 13:00 → 2 free at 13:00); fewer activity fields; whole list rows open
the detail; booking numbers are plain numbers, never visible across tenants; the confirmation price is per vehicle.
Decisions: all activities; start times = opening hours stepped by the duration; one platform-wide number sequence.

| ID | Description | Status | Verification |
|---|---|---|---|
| SIM-T001 | One activity model: create with type + name; editor = name, duration, opening hours, one pool; migration of existing activities | DONE | `simple-activities`, `activities` int ✓ |
| SIM-T002 | `GET …/availability/slots?date=` (staff, agency) and the booking form's start-time picker with free vehicles | DONE | `simple-activities.int.test.ts` ✓ |
| SIM-T003 | Booking numbers (`booking.number`, sequence from 1001) in lists, detail, search, CSV, emails; cross-tenant lookups find nothing | DONE | `dashboard`, `simple-activities`, `notifications`, `reports` int ✓ |
| SIM-T004 | Clickable list rows (bookings, admin organizations/users/support, member lists); "Araç başı fiyat" label | DONE | typecheck/lint ✓ |

## Sprint 13 — Hardening (started 2026-12-10)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-013-T005 | Remove the retired session/participant model (schedules, sessions, categories, session availability, `bookingMode`/`bookingUnit` input) and rewrite its integration tests to the ADR-0015 model (ADR-0016) | DONE | PR #41 (`7d623f8`): `pnpm check` ✓ (153 unit), `pnpm test:integration` ✓ (108, 17 files), CI ✓; last commit not reviewed by Inkspect (credits ran out) |
| SPR-013-T006 | Security review of the whole system against OWASP ASVS 4.0.3 L2 (owner approved 2026-12-16): API (authentication, membership, permission, ownership, partnership, validation, errors), Better Auth sessions and cookies, admin panel and support access, worker/outbox, Pubb, push, mobile (session storage, deep links), headers, secrets, Docker. Report in `docs/security/`, findings fixed in follow-up PRs | IN_PROGRESS | First pass done: `docs/security/SECURITY_REVIEW_2026-12.md`; F-01…F-08 fixed (headers, body limits, log serializer, name limit, units 404, strict schemas, mobile https, `effect` override); tenant-isolation sweep test (38 calls); open: F-09 → T007, R-01…R-04 await owner decisions |
| SPR-013-T007 | Rate limits: tune per endpoint group (sign-in, password reset, writes, reads, mobile), check behind the proxy, tests | TODO | – |
| SPR-013-T008 | Performance: seeded large tenants, concurrent booking load on one slot (no overbooking), list/report query plans, worker throughput; budgets in TESTING_STRATEGY | TODO | – |
| SPR-013-T009 | End-to-end tests: Playwright suite for the web (provider, agency, admin journeys) in CI; Maestro flows for the new mobile screens | TODO | – |
| SPR-013-T010 | Backup and restore drill: PostgreSQL backups, restore into a clean database, RPO/RTO written down (with S14 server) | TODO | – |
| SPR-013-T011 | KVKK: personal-data inventory (web, mobile, e-mail, logs), retention and deletion/anonymisation, privacy notice and processing-agreement drafts (lawyer review by the owner), access logging | TODO | – |
| SPR-013-T012 | Owner requests 2026-12-20: no kind/tax number in settings (PR #72); customer instead of responsible person with phone validation, transfer switch with pick-up place, booking description, ATV riders 2N/2N − 1 (PR #73); price definitions per agency × activity suggested when confirming ("Fiyat Tanım", ADR-0018) | IN_PROGRESS | #72 `76b175d`, #73 `05876a9` merged; price definitions PR open |

## Sprint 15 — Mobile app (ADR-0017; approved by the owner 2026-12-10, runs before S14)

| ID | Description | Status | Verification |
|---|---|---|---|
| SPR-015-T001 | M0 spike: Expo app in `mobile/` (pnpm workspace), HeroUI Native + Uniwind with the web tokens (UI_GUIDELINES §5); verify licences (Uniwind, HeroUI Native, Untitled UI icons), Better Auth Expo sign-in, Pubb in React Native; spike screen on the owner's iPhone (Expo Go) + Android emulator; results into ADR-0017 / TD-034 | DONE (PR #52, `408fcff`) | iPhone Expo Go sign-in/out ✓; Android API 35 + Expo Go 58.0.6 Maestro 5/5 ✓ (`20261210-190417`); Pubb 0.3.0 Expo Go/Hermes compatibility probe ✓; mobile typecheck/export ✓; theme 2/2 ✓; `pnpm check` 157/157 ✓; integration 111/111 ✓; build ✓; CI `verify`/`docker`/`mobile` ✓ |
| SPR-015-T002 | M1 skeleton: sign-in, tab navigation by kind and permission (from `/me`, as on the web; one organization per user, no switcher; platform admins without membership get a "use the web panel" screen, no admin in the app), Turkish catalogue, API client from OpenAPI, problem `reason` → messages; theme token test (mobile vs web) | DONE (PR #54, `9dee1de`) | Android Expo Go 5/5; local build, mobile export and API type generation verified. |
| SPR-015-T003 | M2 today's bookings: provider list/detail with completed/no-show, agency own bookings; pull-to-refresh, refetch on foreground | DONE (PR #55) | Android 5/5 with real outcome writes on two runs; 162 unit and 111 integration tests passed. |
| SPR-015-T004 | M3 booking form: day + start time with free vehicles, vehicles and people, guest details, staff price; agency request | DONE (PR #56) | Confirmed priced provider booking and pending price-free agency request verified on Android and in PostgreSQL. All five mobile flows passed across the suite and targeted provider rerun; 168 unit and 111 integration tests passed. |
| SPR-015-T005 | M4 approvals: pending agency requests and change requests, approve (price) / reject (reason) | IN_PROGRESS | Provider decision queue and version-checked actions implemented; API, Android and CI verification in progress. |
| SPR-015-T006 | M5 push: Better Auth Expo plugin on the server, device-token table + `POST/DELETE /api/v1/me/devices`, worker push from outbox events (no personal data), notification tap opens the booking | IN_PROGRESS | Code done (server + app): `pnpm check` ✓ (172 unit), `pnpm test:integration` ✓ (19 files, 116 incl. `push.int.test.ts`), mobile `tsc` + `expo export` ✓. Delivery to a real phone pending the owner's setup (EAS project, FCM/APNs) and a development build |
| SPR-015-T007 | M6 store testing: EAS builds, TestFlight + Play internal testing (needs the S14 server and the owner's store accounts) | BLOCKED (S14) | – |
| SPR-015-T008 | Modernize mobile sign-in with Cappadocia artwork, a handwritten wordmark centered below the illustration and the existing brand palette | DONE | Android smoke and wrong-password flows passed; mobile typecheck and iOS/Android export passed. |
| SPR-015-T009 | Mobile redesign, phase 1 (owner request 2026-12-13): light theme only; shared screen kit (headers, sections, stat tiles, filter chips, day strip, booking cards, empty states, Heroicons); tabs Home · Bookings · centre "+" (new booking / new request) · Approvals or Providers · Menu (account, organization, web panel, sign-out); start page from `/dashboard`; bookings by day with status filters and search; redesigned booking detail, approval cards and booking wizard; agency provider list with a booking shortcut | IN_PROGRESS | Merged as PR #62 (`979fe5f`): mobile `tsc` + `expo export` (iOS/Android) ✓, root `pnpm check` ✓ (172 unit), `pnpm mobile:api --check` ✓; Codex P2s fixed, Inkspect P2 (day picker range) fixed in T010. Device check by the owner in Codex (Maestro flows updated) |
| SPR-015-T010 | Mobile parity, phase 2: booking edit (time, vehicles, people, guest), cancel, history and agency change requests, as on the web booking pages | IN_PROGRESS | Code done: `booking-edit/[id]` (PATCH with `expectedVersion`, slots with `bookingId`, change request for agencies), detail actions (edit, cancel with reason, withdraw change, provider link to Approvals), history timeline, cancel source and unit price; bookings day strip browses by week. `bookingActions` unit-tested (3). Mobile `tsc` + `expo export` ✓, `pnpm check` ✓ (39 files, 175 tests). Merged as PR #63 (`361fdfb`); Codex P2 (new day without a time) fixed. Device check by the owner |
| SPR-015-T011 | Mobile parity, phase 3 (providers): activities (list, detail, hours, status), resources (pools, units, unavailability), reports | IN_PROGRESS | Code done with T012 in one PR: `manage/activities`, `manage/activity/[id]` (general, duration, opening hours editor, sold pool, status), `manage/resources`, `manage/pool/[id]` (edit, archive, units, unavailability windows), `manage/reports` (presets, breakdowns, KPI, occupancy). Pure helpers unit-tested (`mobile-manage.test.ts`, 3). Mobile `tsc` + `expo export` ✓, `pnpm check` ✓ (40 files, 178 tests). Device check by the owner |
| SPR-015-T012 | Mobile parity, phase 4: settings in the app (organization, team members, booking settings for providers) and reports for agencies | IN_PROGRESS | Code done: Menu → Yönetim / Ayarlar; `manage/organization` (PATCH, `organization:update`), `manage/team` (add with set-password link shared via the share sheet, role, remove, new link), `manage/booking-settings` (cut-offs, policy). Agencies get reports and settings. Device check by the owner |
