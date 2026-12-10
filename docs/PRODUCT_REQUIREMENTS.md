# Product Requirements

Status legend: **[APPROVED]** given by the product owner · **[PROPOSED]** recommendation awaiting approval ·
**[PENDING]** open question · **[ASSUMPTION]** working assumption, must be confirmed · **[FUTURE]** out of MVP.

## 1. Vision

Aktiverno connects tourism **activity operators** with **authorized sales partners** (travel agencies, hotels, other resellers).
Operators manage activities, resources, schedules, capacity, pricing, bookings, employees and partners.
Partners see live availability of their partnered operators and create, modify and cancel bookings.
Multiple partners book the same operator's capacity concurrently; overbooking must be impossible. [APPROVED]

Business model: subscription-based, commission-free B2B SaaS. [APPROVED]
Markets: Turkey first, international. The current release uses Turkish. Locale catalogues support adding languages when needed (ADR-0012).

## 2. Actors

| Actor | Description | Status |
|---|---|---|
| Platform Administrator | Aktiverno staff. Manages organizations, users, subscriptions, platform reporting, audit. | APPROVED |
| Activity Operator | Organization with the `OPERATOR` capability. Owns activities, resources and capacity. | APPROVED |
| Sales Partner | Organization with the `PARTNER` capability (agency, hotel, other). Books operator capacity. | APPROVED |
| Organization employee | A user with a membership and role inside one or more organizations. | APPROVED |
| End customer (guest) | The tourist being booked. **No account in MVP**; exists only as booking guest data. | APPROVED (B2C is future) |

One organization may hold both capabilities. A user may belong to many organizations. [APPROVED]

## 3. Product Areas

| Area | MVP | Notes |
|---|---|---|
| Aktiverno Admin | Yes (minimal) | Platform administration inside the same Next.js app (`/admin`). |
| Aktiverno Business | Yes | Operator workspace. |
| Aktiverno Partner | Yes | Partner workspace. Same app; navigation depends on active organization capabilities. |
| Aktiverno API | Partially | The internal `/api/v1` REST API is the same API that future external clients use. Public API keys are FUTURE. |
| Aktiverno Mobile | FUTURE | Consumes `/api/v1`; no architectural change required. |
| Aktiverno Explore (B2C) | FUTURE | |
| Aktiverno Connect (integrations) | FUTURE | Channel managers, payment, accounting. |

All areas live in one repository and one deployable application during MVP. [PROPOSED — ADR-0001]

## 4. MVP Scope [PROPOSED]

### In scope

1. Authentication: email + password, email verification, password reset, sessions (Better Auth).
2. Organizations: create, profile, capabilities (operator / partner), time zone, default currency, locale.
3. Membership: invite employees, assign roles, remove members, switch active organization.
4. Permission-based authorization with predefined roles (custom roles: PENDING Q-07).
5. Partnerships: operator invites a partner organization (or partner requests), activation, suspension, termination.
6. Activity catalog: configurable activity types, activities, duration, buffers, participant rules, resource requirements.
7. Resources: resource pools (quantity-based) and individually identifiable resource units; maintenance and unavailability windows.
8. Scheduling: each activity's start times come from its opening hours stepped by its duration (ADR-0015/0016).
9. Availability: resources still free per start time, computed from PostgreSQL.
10. Booking engine: create, confirm, modify (date/time/resource count), cancel, complete, no-show; idempotent; overbooking-proof.
11. Pricing: the provider enters each booking's price per resource or as a total (ADR-0014).
12. Dashboards: operator (today's bookings, people, resources, revenue), partner (my bookings), admin (organizations).
13. Booking calendar and list with filters.
14. Basic reporting: bookings and revenue by date, activity and partner (on-screen + CSV export).
15. Audit log for business-critical operations.
16. Turkish UI with localizable text, light/dark mode, responsive.
17. Live availability refresh: Pubb realtime notifications trigger client refetch; polling as fallback (ADR-0010).
18. Email notifications for invitations and booking state changes (provider PENDING TD-009).

### Out of scope for MVP [PROPOSED]

Payments and online collection · invoicing / e-Fatura / accounting · commission settlement · B2C marketplace and end-customer accounts ·
mobile apps · public API keys / webhooks for third parties · channel-manager integrations · subscription billing automation
(subscriptions are managed manually by platform admins in MVP; PENDING Q-12) · SMS/WhatsApp · advanced analytics ·
multi-branch resource sharing between organizations · dynamic pricing / yield management · waitlists.

## 5. Non-Functional Requirements [PROPOSED]

| Category | Requirement |
|---|---|
| Consistency | Zero overbooking under concurrent requests; proven by automated tests against real PostgreSQL. |
| Isolation | No cross-tenant data leakage at API, application, query and cache layers. |
| Availability | Single VPS deployment target; graceful degradation when Redis or realtime provider is down. |
| Performance | p95 < 300 ms for availability and booking creation at MVP load (assumed ≤ 200 orgs, ≤ 50 concurrent booking requests per operator). [ASSUMPTION] |
| Security | OWASP ASVS L2 as guideline; secure cookies; rate limiting; audit logs. |
| Privacy | KVKK and GDPR: data minimization, retention policy, data subject requests (see SECURITY.md). |
| i18n | Turkish catalogue and locale-aware formatting. Current defaults are Europe/Istanbul and TRY (ADR-0012). |
| Accessibility | WCAG 2.1 AA target (React Aria based components). |
| Observability | Structured JSON logs with request ID and organization ID; health endpoints. |
| Portability | Docker images; deployable on a Linux VPS; no vendor lock-in for core data. |
| Maintainability | Module boundaries enforced by tooling (dependency-cruiser proposed). |
| API | Versioned (`/api/v1`), OpenAPI-documented, backward compatible within a major version. |

## 6. Success Criteria for MVP [PROPOSED]

- An operator can onboard, configure an activity with a resource pool, open it for sale and take a first agency request in < 30 minutes.
- A partner can see availability and create a booking in < 1 minute.
- Concurrency test: N parallel booking requests against capacity C never allocate more than C.

## 7. Open Questions

See `docs/BUSINESS_RULES.md` §9 (business) and `docs/development/TECHNOLOGY_DECISIONS.md` (technical).
