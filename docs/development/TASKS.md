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

## Sprint 1 — Engineering Foundation (not started; requires approval)

### SPR-001-T001 — Scaffold Next.js application
- Priority: P0 · Depends: SPR-000-T011 · Status: TODO
- Description: Create Next.js 16 (App Router, TypeScript strict, `src/` dir) with chosen package manager (TD-004); `output: "standalone"`; remove boilerplate.
- Acceptance: `dev`, `build`, `typecheck` scripts work; strict TS; no unused deps; versions recorded in TECHNOLOGY_DECISIONS.
- Verification: run `build` and `typecheck`, record output in HANDOFF.

### SPR-001-T002 — Lint, format and boundaries
- P0 · Depends: T001 · TODO
- ESLint (Next.js config) + Prettier; dependency-cruiser with module boundary rules from ARCHITECTURE §3 and a forbidden-`$queryRawUnsafe` rule.
- Acceptance: `lint` and `depcruise` scripts pass on clean tree and fail on a deliberate violation (demonstrated in a test fixture or recorded manually).

### SPR-001-T003 — Local infrastructure with Docker Compose
- P0 · Depends: T001 · TODO
- `docker-compose.yml`: PostgreSQL (TD-003), Redis (TD-030), Mailpit; healthchecks; named volumes; ports bound to `127.0.0.1` only. `.env.example`.
- Acceptance: `docker compose up -d` yields healthy services; no secrets committed.

### SPR-001-T004 — Prisma 7 setup
- P0 · Depends: T003 · TODO
- `prisma.config.ts`, multi-file schema folder, `@prisma/adapter-pg`, singleton client in `src/infrastructure/database`, transaction helper; migration enabling `btree_gist`.
- Acceptance: `prisma migrate dev` creates the baseline migration locally; client connects in an integration test.

### SPR-001-T005 — Shared kernel
- P0 · Depends: T001 · TODO
- `src/shared`: typed domain/application errors, RFC 9457 problem mapper, `RequestContext` type, Money, ID generation (TD-011), pagination types, Zod setup (TD-005).
- Acceptance: unit tests for problem mapping and Money arithmetic pass.

### SPR-001-T006 — Logging and health endpoints
- P1 · Depends: T004, T005 · TODO
- Pino logger with redaction + request ID; `/api/health/live`, `/api/health/ready` (DB check, Redis degraded status).
- Acceptance: API tests for both endpoints; logs are JSON with redaction verified by a unit test.

### SPR-001-T007 — Test infrastructure
- P0 · Depends: T004 · TODO
- Vitest projects: `unit`, `integration` (real PostgreSQL via TD-017 choice); DB reset strategy; example integration test.
- Acceptance: `test` and `test:integration` run green locally; documented in AGENTS.md §13.

### SPR-001-T008 — Dockerfile (production image)
- P1 · Depends: T001, T006 · TODO
- Multi-stage, non-root, healthcheck, standalone output, SIGTERM handling; worker entrypoint placeholder.
- Acceptance: image builds; container starts and passes healthcheck locally; image size recorded.

### SPR-001-T009 — CI pipeline
- P1 · Depends: T002, T007 · TODO
- GitHub Actions: install → typecheck → lint → depcruise → unit → integration (PostgreSQL service) → build.
- Acceptance: workflow file reviewed; runs green on the first PR (requires push approval).

### SPR-001-T010 — OpenAPI skeleton
- P2 · Depends: T005 · TODO
- Generation from Zod (TD-029), served at `/api/v1/openapi.json`, includes health and problem schema.
- Acceptance: document validates against OpenAPI 3.1 schema in a test.

### SPR-001-T011 — Inkspect AI pull request review
- P1 · Depends: TD-031 owner inputs, first push approval · IN_PROGRESS (installed and connected 2026-12-08; test PR review pending)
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

## Sprint 2 — Identity (outline)

| ID | Description | Priority | Status |
|---|---|---|---|
| SPR-002-T001 | Spike: Better Auth latest stable + organization plugin + access control + Prisma adapter; validate ADR-0008 | P0 | TODO |
| SPR-002-T002 | Email/password sign-up, sign-in, sign-out, sessions (secure cookies) | P0 | TODO |
| SPR-002-T003 | Email verification and password reset via email adapter (Mailpit in dev) | P0 | TODO |
| SPR-002-T004 | Auth rate limiting (Redis) | P1 | TODO |
| SPR-002-T005 | i18n (TD-012) + app shell with Untitled UI, light/dark mode | P1 | TODO |
| SPR-002-T006 | Auth screens (tr/en) | P1 | TODO |
| SPR-002-T007 | `RequestContext` builder from session; `GET /api/v1/me` | P0 | TODO |
| SPR-002-T008 | Tests: auth API tests, enumeration safety, rate limit | P0 | TODO |

Acceptance criteria are written in full when Sprint 2 starts.
