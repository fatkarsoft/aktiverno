# Technology Decisions

Statuses: **APPROVED** (owner) · **PROPOSED** (awaiting approval) · **PENDING** (needs info/decision) · **DEFERRED** (not needed for MVP) · **REJECTED**.
Versions below were checked on 2026-12-07 via official sites/release notes; exact versions are pinned when installed (Sprint 1) and re-verified then.

## 1. Approved Stack — verification notes

| Technology | Status | Verification notes (2026-12-07) |
|---|---|---|
| Next.js | APPROVED | Current major is 16 (16.3 line received security releases in Aug 2026; monthly security release program, latest Nov 2026). Use latest 16.x patch, App Router, `output: "standalone"`. |
| Better Auth | APPROVED | Docs show v1.6 stable docs and v1.8 beta; organization plugin with members, invitations, teams, access control and dynamic roles. Pin latest stable 1.x in Sprint 2 spike. MIT license. |
| PostgreSQL | APPROVED | Version pinned in Sprint 1 (TD-003). Needs `btree_gist` extension. |
| Prisma ORM | APPROVED | v7 stable (7.9.x as of Jul 2026); Rust-free client, `prisma.config.ts`, ESM, driver adapter `@prisma/adapter-pg`. Requires Node ≥ 20.19, recommended 22.x, TypeScript ≥ 5.4 (5.9 recommended). Prisma 8 is a release candidate → **do not use** until stable. |
| Redis | APPROVED | Use official `redis` image; license of Redis ≥ 7.4 (RSALv2/SSPLv1, and AGPL option since Redis 8) acceptable for self-hosted internal use — confirm (TD-030). Valkey is a BSD drop-in alternative if licensing is a concern. |
| Pubb (pubb.io) | APPROVED (owner, 2026-12-07) | "Pub.io" in the original brief = **Pubb**. Hosted realtime service: WebSocket clients (`wss://ws.pubb.io`), HTTP publish `POST https://api.pubb.io/api/apps/{APP_ID}/events` (Bearer app secret, 202 = accepted), public/private/presence channels, `Idempotency-Key` on publish, 10 KiB payload, up to 100 channels per publish. **No message history; delivery only to connected subscribers; no delivery receipt.** JS SDK `@pubb/sdk` 0.3.0 on npm, MIT, zero runtime deps, ESM+CJS, Node ≥ 22, server entry `@pubb/sdk/server` (pubbio/sdk-js). Plans: Free (100 connections, 1M msgs/mo), Starter $9 (500), Pro $29 (2,000), Scale $79 (10,000). Not stated publicly: data location, SLA, self-hosting — see TD-032. Design: ADR-0010. |
| Inkspect | APPROVED (owner, 2026-12-07) | Self-hosted AI pull-request code review (github.com/inkspect-code-review/inkspect, MIT). Docker Compose stack: dashboard, API, Rust review engine, workers, PostgreSQL, Qdrant. Needs a GitHub App + webhook, model access (AWS credentials/region by default, or Inkspect's own provider via `INKSPECT_API_KEY`), model + budget config, HTTPS origin, SMTP or GitHub OAuth. Dev-tooling only — not part of the Aktiverno runtime. See TD-031. |
| Untitled UI React (free) | APPROVED | Open-source components MIT-licensed; copy-in components via CLI; React 19.2, Tailwind CSS v4.3, TypeScript 5.9, React Aria. PRO components/pages are separately licensed → not used. |
| Tailwind CSS | APPROVED | v4.x (match Untitled UI). |
| Docker | APPROVED | Compose for local and VPS (ADR-0007). |
| REST + OpenAPI | APPROVED | OpenAPI 3.1 generated from schemas (TD-029). |

## 2. Decision Register

| ID | Topic | Status | Proposal / notes |
|---|---|---|---|
| TD-001 | Realtime provider identity | **RESOLVED** (2026-12-07) | Owner confirmed **Pubb** (pubb.io, github.com/pubbio). Verified capabilities in §1; integration design ADR-0010. |
| TD-002 | Node.js runtime + base image | PROPOSED | Node.js 24 LTS (or 22 LTS) — choose the Active LTS supported by Next.js 16 and Prisma 7 at install time; `node:<lts>-alpine` runtime image. |
| TD-003 | PostgreSQL version | PROPOSED | Latest stable major supported by Prisma 7 (17 or 18), official Docker image. |
| TD-004 | Package manager | PROPOSED | **pnpm** (strict dependency resolution, fast, lockfile). Alternative: npm (zero setup). Requires Corepack on dev machines. |
| TD-005 | Zod (validation) | PROPOSED — MVP needed | Request/response validation shared by API, forms and OpenAPI generation. MIT. Alternatives: Valibot, ArkType. Better Auth also uses Zod internally. |
| TD-006 | Mobile/API authentication | PENDING (future) | Better Auth bearer / JWT plugins or Expo plugin; decide before mobile work. Web uses cookies. |
| TD-007 | BullMQ | DEFERRED | See ADR-0006. Revisit on job volume. |
| TD-008 | Better Auth secondary storage in Redis | DEFERRED | Only if session lookups become a bottleneck. |
| TD-009 | Email provider | PENDING | Candidates: Amazon SES, Resend, Postmark, SMTP. Requires owner choice (cost, KVKK). Dev: Mailpit container. |
| TD-010 | dependency-cruiser | PROPOSED — MVP needed | Enforce module boundaries and no cycles in CI. MIT. Alternative: ESLint `import/no-restricted-paths`/boundaries plugin. |
| TD-011 | ID strategy | PROPOSED | UUID v7 generated in app (`uuid` package, MIT) or PostgreSQL 18 `uuidv7()` if PG 18 chosen (no dependency). |
| TD-012 | i18n library | PROPOSED — needs approval (not in candidate list) | `next-intl` (MIT) — App Router support, ICU messages, locale routing. Alternative: minimal own dictionary loader (YAGNI-friendly but loses pluralization/ICU). |
| TD-013 | DB roles and RLS | PROPOSED / DEFERRED | Separate migration vs app roles; revoke UPDATE/DELETE on `audit_log` for app role. RLS deferred (ADR-0003). |
| TD-014 | Hosting provider & region | PENDING — owner | KVKK cross-border transfer implications (Turkey vs EU). |
| TD-015 | Calendar / scheduler UI | PROPOSED — later sprint | FullCalendar **standard (MIT) plugins only**; its resource-timeline/scheduler plugins are commercially licensed → do not use without approval. Alternative: custom day/week grid on Untitled UI. Decide at Sprint 13. |
| TD-016 | Vitest | PROPOSED — MVP needed | Unit/integration/API tests. MIT. Alternative: Jest (slower ESM support). |
| TD-017 | Testcontainers | PROPOSED | Real PostgreSQL per test run. MIT. Alternative: docker-compose test service (simpler on CI). Decide in Sprint 1; Windows dev machines need Docker Desktop either way. |
| TD-018 | Playwright | PROPOSED — later | E2E. Apache-2.0. Start at first vertical slice with UI. |
| TD-019 | GitHub Actions | PROPOSED | CI pipeline per TESTING_STRATEGY §6. Free minutes for private repos are limited — monitor. AI review is done by Inkspect (GitHub App), not by an Actions step. |
| TD-020 | Reverse proxy | PENDING | Caddy (automatic HTTPS, small config) vs Nginx (in the prompt's list, widely known). Recommendation: Caddy for MVP simplicity. |
| TD-021 | Pino | PROPOSED — MVP needed | Structured JSON logging with redaction. MIT. |
| TD-022 | TanStack Query | PROPOSED — when client data fetching starts | Polling/refetch for availability, cache invalidation. MIT. |
| TD-023 | React Hook Form | PROPOSED — first forms | With Zod resolver. MIT. Alternative: React 19 form actions only. |
| TD-024 | TanStack Table | PROPOSED — first data tables | Headless; pairs with Untitled UI table styles. MIT. |
| TD-025 | Zustand | DEFERRED | No global client state need identified. |
| TD-026 | Recharts | DEFERRED → Reporting sprint | Check whether Untitled UI free charts (built on Recharts) suffice. MIT. |
| TD-027 | OpenTelemetry | DEFERRED | Logs + health checks are enough for MVP. |
| TD-028 | TypeScript | PROPOSED — strongly recommended | Strict mode. Required by Prisma 7 ≥ 5.4; Untitled UI is TS. |
| TD-029 | OpenAPI generation | PROPOSED | Generate from Zod schemas (e.g. `zod-openapi` or `@asteasolutions/zod-to-openapi`, MIT) — pick in Sprint 1 after compatibility check with the Zod major in use. |
| TD-030 | Redis distribution/license | PENDING | Redis (RSAL/SSPL/AGPL) vs Valkey (BSD). Both fine for self-hosting; owner preference. |
| TD-031 | Inkspect setup | DECIDED (owner): run **locally** with Docker Desktop | GitHub must reach the webhook (`/api/webhooks/github`) and Inkspect needs a public HTTPS origin (`BETTER_AUTH_URL`) → expose the local port (default 3002) through a tunnel (Cloudflare Tunnel proposed; ngrok alternative). Reviews only run while the PC, Docker and tunnel are up. Still needed: GitHub App on `fatkarsoft/aktiverno`, sign-in method (GitHub OAuth proposed), model provider (AWS region/models) + review budget, optional separate Pubb app for its live UI. Source code is sent to the model provider. Task SPR-001-T011. |
| TD-032 | Pubb operational details | Plan: owner has the full plan (2026-12-07) | Dev app created by owner: App ID `de76d281-9cb4-4996-b6fe-fa15bbad8218` (public key in `.env.example`; secret only in local `.env.local`). One Pubb app per environment: `aktiverno-staging` / `aktiverno-prod` before deployment (optional `inkspect`). Credentials go only into local/server env files, never into the repo or chat. Still open: data location/region and DPA (KVKK) — ask Pubb. Webhooks not needed. |

## 3. Dependency Admission Checklist

Before adding any dependency: purpose and MVP necessity · alternatives considered · license (MIT/Apache/BSD preferred; no paid/copyleft surprises) ·
maintenance activity and security advisories · compatibility with Next.js 16 / React 19 / Node LTS / ESM · bundle impact (client deps) ·
record the decision here (and an ADR if architectural).
