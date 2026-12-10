# Project State

_Last updated: 2026-12-10 (S15 planning, ADR-0017) by Claude Code (Opus 5.5)_

| Item | Value |
|---|---|
| Current phase | Sprint 12 — Reporting |
| Current sprint | S12 |
| Current task | Mobile app plan (ADR-0017, S15) in review; next SPR-015-T001 (M0 spike) |
| Branch | `docs/mobile-app-plan` |

## Implemented features
Identity: Better Auth email/password, verification, reset, `/api/v1/me`, auth rate limits (Redis optional). Web UI: Untitled UI shell, Turkish only (next-intl catalogue), light/dark, auth screens. Organizations: provider/agency kinds (ADR-0012), created by the platform admin panel (`/admin`, set-password links, suspend), switch/settings, code-defined roles and permissions, tenant isolation tests, audit log. Team members added by owners with set-password links, transactional outbox + background worker. Resource pools, units, unavailability. Activities (sessions/rentals, booked by people or vehicles), participant types, resource requirements, booking rules. Session plans and sessions (90-day horizon, worker roll-forward), availability per session and rental range, base prices with seasons. Bookings by provider staff with allocation under locks (no overbooking), price snapshot, idempotency, cancellation. Agency booking: browse every active provider, PENDING requests holding capacity 24 h, provider confirm/reject, automatic expiry, agency cancel until the cut-off, paginated booking lists. Dev seed (`pnpm db:seed`). Booking lifecycle: staff and agency modifications (agency changes of confirmed bookings as change requests), completed/no-show, booking history. Booking emails to the other party and realtime screen refresh (Pubb, polling fallback). Start pages for providers and agencies, weekly booking calendar, list filters. Left sidebar + top bar, wide-screen layouts. Platform administration: users (block, sign out everywhere), audit viewer, support access (ADR-0013). Reports: revenue by activity day with breakdowns, occupancy (slots, resources), CSV export, admin overview. Pricing (ADR-0014): no price lists; providers price each booking; agencies book without a price. One activity model (ADR-0015): vehicles × fixed duration at the day's free start times, plain booking numbers, clickable list rows. Engineering foundation: Next.js 16 app skeleton, shared kernel, Prisma 7 + baseline migration, health endpoints, OpenAPI document, tests, Dockerfile, CI. Tooling: Inkspect AI PR review (SPR-001-T011).

## Incomplete / next
- SPR-013-T005 (ADR-0016) merged (PR #41). Production launch (S14) on hold by the owner; the mobile app (S15, ADR-0017: React Native + Expo + HeroUI Native, design follows the web tokens) is next, starting with the M0 spike. Remaining Sprint 13 hardening items (security review, E2E, KVKK, backup drill, rate limits, performance) not yet scheduled. Subscriptions/plans (FR-ADM-02) deferred by the owner. Inkspect credits ran out; the last commit of PR #41 waits for its review.
- Owner approval of ADR-0001…0010 (still `Proposed`); answers to business questions Q-01…Q-18 (`docs/BUSINESS_RULES.md` §9).

## Current architecture (proposed)
API-first modular monolith on Next.js 16 + TypeScript; Better Auth; PostgreSQL + Prisma 7; Redis (rate limiting); worker process with
PostgreSQL outbox; Pubb for realtime refetch notifications; Inkspect for AI PR review (tooling); Docker Compose on a Linux VPS. Modules: identity, organizations, catalog, pricing, reservations,
notifications, reporting, subscriptions, audit, platform-admin. See `docs/ARCHITECTURE.md`.

## Known bugs
None (no code).

## Technical debt
- None open (the retired session/participant code is removed by SPR-013-T005).

## Blockers
None. (TD-001 resolved: realtime provider is **Pubb**, pubb.io — ADR-0010. Inkspect approved for AI PR review — TD-031.)

## Pending decisions
Business: Q-01…Q-18. Technical: TD-004 (package manager), TD-009 (email), TD-012 (i18n lib approval),
TD-014 (hosting/KVKK), TD-020 (proxy), TD-030 (Redis vs Valkey), TD-031 (Inkspect: local Docker decided; tunnel, GitHub App, models/budget open), TD-032 (Pubb full plan; apps per env, data location/DPA open).
All ADRs (0001–0010) are `Proposed`.

## Last verified build status
2026-12-08: CI PR #3 ✓ — `verify` (Node 24, PostgreSQL 17) and `docker` (compose services healthy; production image builds, runs non-root, ready with database + redis up, healthy, SIGTERM exit 143).

## Last verified test status
2026-12-08: unit 13 files / 61 tests ✓, integration 3 files / 9 tests ✓ (sandbox PostgreSQL 16 and CI PostgreSQL 17).

## Next recommended action
Start Sprint 2 with SPR-002-T001 (Better Auth spike, validate ADR-0008). Business questions Q-01…Q-18 needed before Sprint 4.
