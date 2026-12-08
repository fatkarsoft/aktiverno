# Project State

_Last updated: 2026-12-08 (Sprint 1) by Claude Code (Opus 5.5)_

| Item | Value |
|---|---|
| Current phase | Sprint 1 — Engineering foundation |
| Current sprint | S1 |
| Current task | SPR-001-T001…T010 IN_REVIEW (branch `feature/SPR-001-foundation`, not pushed yet) |
| Branch | `feature/SPR-001-foundation` (local, cloud sandbox) on top of `main` `4f0d279` |

## Implemented features
Engineering foundation only (no business features): Next.js 16 app skeleton, shared kernel, Prisma 7 + baseline migration, health endpoints, OpenAPI document, tests, Dockerfile, CI. Tooling: Inkspect AI PR review (SPR-001-T011).

## Incomplete / next
- Sprint 1 PR: push + review + merge (owner approval needed for each push).
- Owner-side checks on Windows: Docker Compose services, `pnpm install`, `pnpm dev`, Docker image build.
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
2026-12-08, agent sandbox (Node 22.23, PostgreSQL 16): `pnpm typecheck` ✓, `pnpm lint` ✓, `pnpm build` ✓. Docker image and CI not run yet.

## Last verified test status
2026-12-08: `pnpm test` 12 files / 45 tests ✓; `pnpm test:integration` 2 files / 5 tests ✓ (PostgreSQL 16).

## Next recommended action
Owner approves pushing `feature/SPR-001-foundation` and opening the PR; owner verifies `docker compose up -d`, `pnpm install`, `pnpm dev` on Windows. After merge: Sprint 2 (identity). Business questions Q-01…Q-18 still open (needed from Sprint 4).
