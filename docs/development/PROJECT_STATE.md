# Project State

_Last updated: 2026-12-08 (Sprint 1) by Claude Code (Opus 5.5)_

| Item | Value |
|---|---|
| Current phase | Sprint 1 — Engineering foundation |
| Current sprint | S1 |
| Current task | Sprint 1 closed; owner verifies Docker setup (T003, T008). Next: Sprint 2 (identity) after approval |
| Branch | `main` at `101d247` (PR #2 merged) |

## Implemented features
Engineering foundation only (no business features): Next.js 16 app skeleton, shared kernel, Prisma 7 + baseline migration, health endpoints, OpenAPI document, tests, Dockerfile, CI. Tooling: Inkspect AI PR review (SPR-001-T011).

## Incomplete / next
- Owner-side checks on Windows: `docker compose up -d`, `pnpm install`, `pnpm dev`, `docker build .` (closes SPR-001-T003, T008).
- Sprint 2 (identity) not started — requires approval.
- Owner approval of ADR-0001…0010 (still `Proposed`); answers to business questions Q-01…Q-18 (`docs/BUSINESS_RULES.md` §9).

## Current architecture (proposed)
API-first modular monolith on Next.js 16 + TypeScript; Better Auth; PostgreSQL + Prisma 7; Redis (rate limiting); worker process with
PostgreSQL outbox; Pubb for realtime refetch notifications; Inkspect for AI PR review (tooling); Docker Compose on a Linux VPS. Modules: identity, organizations, partnerships, catalog, pricing, reservations,
notifications, reporting, subscriptions, audit, platform-admin. See `docs/ARCHITECTURE.md`.

## Known bugs
None (no code).

## Technical debt
None yet.

## Blockers
None. (TD-001 resolved: realtime provider is **Pubb**, pubb.io — ADR-0010. Inkspect approved for AI PR review — TD-031.)

## Pending decisions
Business: Q-01…Q-18. Technical: TD-004 (package manager), TD-009 (email), TD-012 (i18n lib approval),
TD-014 (hosting/KVKK), TD-020 (proxy), TD-030 (Redis vs Valkey), TD-031 (Inkspect: local Docker decided; tunnel, GitHub App, models/budget open), TD-032 (Pubb full plan; apps per env, data location/DPA open).
All ADRs (0001–0010) are `Proposed`.

## Last verified build status
2026-12-08: CI on PR #2 final commit `fd9cb69` ✓ (Node 24, PostgreSQL 17: typecheck, lint, format, depcruise, unit, migrate deploy, integration, build). Docker image not built yet.

## Last verified test status
2026-12-08: unit 13 files / 61 tests ✓, integration 3 files / 9 tests ✓ (sandbox PostgreSQL 16 and CI PostgreSQL 17).

## Next recommended action
Owner runs the local setup from README on Windows and reports the result; then approves Sprint 2 (start with SPR-002-T001 Better Auth spike). Business questions Q-01…Q-18 needed before Sprint 4.
