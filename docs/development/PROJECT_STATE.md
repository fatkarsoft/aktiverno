# Project State

_Last updated: 2026-12-08 by Claude Code (Opus 5.5)_

| Item | Value |
|---|---|
| Current phase | Phase 0 — Product analysis & architecture foundation |
| Current sprint | S0 |
| Current task | SPR-000-T011 — owner review of Phase 0 (waiting); PR #1 (Inkspect setup docs) open |
| Branch | `main` at `851ed17`; open: `feature/SPR-001-inkspect-setup` (Inkspect test PR) |

## Implemented features
No application code. Tooling: Inkspect AI PR review running locally and verified on PR #1 (SPR-001-T011).

## Incomplete / next
- Owner approval of Phase 0 documents, ADR-0001…0009 and roadmap.
- Answers to open business questions Q-01…Q-18 (`docs/BUSINESS_RULES.md` §9).
- Sprint 1 (engineering foundation) not started — requires explicit approval.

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
N/A — nothing to build.

## Last verified test status
N/A — no tests exist.

## Next recommended action
Owner reviews Phase 0, answers open questions, approves ADRs and authorizes the initial commit/push and Sprint 1 (start with SPR-001-T001).
