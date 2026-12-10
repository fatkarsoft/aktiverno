# AGENTS.md — Aktiverno

Authoritative instructions for every AI coding agent (Claude Code, OpenAI Codex, others).
Keep this file short. Details live in `docs/`. If this file and a detailed doc disagree, stop and report it.

## 1. Project Overview

Aktiverno is a multi-tenant B2B SaaS for tourism activity reservations, resource capacity management and operations.
Activity operators (ATV, horse riding, jeep safari, boat, balloon, rafting, any configurable activity) sell capacity
to authorized sales partners (travel agencies, hotels). Preventing overbooking under concurrency is the top business invariant.

- Architecture: API-first modular monolith, microservice-ready. See `docs/ARCHITECTURE.md`.
- Product scope: `docs/PRODUCT_REQUIREMENTS.md`, `docs/FUNCTIONAL_REQUIREMENTS.md`, `docs/BUSINESS_RULES.md`.
- Current status: `docs/development/PROJECT_STATE.md` and `docs/development/HANDOFF.md`.

## 2. Language Rules

- Talk to the product owner in **Turkish**.
- Source code, technical docs, DB definitions, API contracts, commit messages: **English**.
- The current web and mobile UI language is Turkish. Keep user-facing text in locale catalogues so additional languages can be added later (ADR-0012, ADR-0017).

## 3. Approved Technologies (do not replace without explicit owner approval)

Next.js · Better Auth · PostgreSQL · Prisma · Redis · Pubb (pubb.io realtime, `@pubb/sdk`; see ADR-0010) · Untitled UI React FREE ·
Tailwind CSS · Docker · REST + OpenAPI · Git/GitHub · Modular Monolith · Inkspect (self-hosted AI pull request review, TD-031) ·
Mobile app (ADR-0017, `mobile/` only): React Native + Expo · HeroUI Native + Uniwind (theme = the web's Untitled UI tokens).

Not allowed without approval: .NET, NestJS, Express, Drizzle, other primary frameworks or UI design systems, Untitled UI PRO,
paid dependencies, Kubernetes, microservices.

Proposed/pending decisions: `docs/development/TECHNOLOGY_DECISIONS.md` and `docs/adr/`.
Verify version, license and compatibility before adding any dependency; record the reason in TECHNOLOGY_DECISIONS.md.

## 4. Architecture Rules

- Business logic lives in `src/modules/<module>/{domain,application}` and is framework-independent
  (no Next.js, React, `Request`/`Response`, or Prisma types in `domain/`).
- Route Handlers (`src/app/api/v1/**`) are thin: authenticate → build request context → validate → call use case → map result.
- Server Actions may call use cases but are never the only entry point for a business operation.
- A module may import another module only through its `contracts/` (public API). Never import another module's internals or persistence models.
- No circular module dependencies.
- Booking, availability and resource allocation stay inside one transactional boundary (the `reservations` module owns allocation, ADR-0002).
- PostgreSQL is the source of truth for capacity. Redis is never authoritative. Realtime never replaces transactions.
- Every tenant-scoped query is filtered by an organization ID taken from the server-side request context, never from the client.
- Raw SQL only with parameters (`Prisma.sql` / tagged templates). Never `$queryRawUnsafe` with interpolated input.
- Avoid speculative abstractions (KISS, YAGNI). Add an interface only when there are two implementations or a test seam is needed.

## 5. Coding Conventions

- TypeScript strict mode. No `any` without a comment explaining why.
- File names: `kebab-case.ts`. Types/classes: `PascalCase`. Functions/variables: `camelCase`. DB tables/columns: `snake_case` (Prisma `@@map`/`@map`).
- Money: integer minor units + ISO 4217 currency. Time: store UTC (`timestamptz`), convert with the organization's IANA time zone.
- Validation at the edges with schemas (Zod proposed, TD-005). Domain errors are typed and mapped to RFC 9457 Problem Details.
- Conventional Commits with task ID: `feat(bookings): allocate capacity atomically [SPR-009-T003]`.

## 6. Testing Requirements

See `docs/TESTING_STRATEGY.md`. Minimum per feature: unit tests for domain rules, integration tests against real PostgreSQL
for persistence/locking, API tests for auth + tenant isolation. Concurrency tests are mandatory for anything touching capacity.
Never claim tests passed unless they were executed and passed in this session; paste the command and result summary into HANDOFF.md.

## 7. Security Requirements

See `docs/SECURITY.md`. Every protected operation checks: authenticated identity → active membership in the active organization →
permission → resource ownership → active partnership (when acting across organizations). Never trust client-provided tenant IDs or roles.
Never commit secrets. Never log personal data or tokens.

## 8. Documentation Requirements

Update the relevant doc in the same change as the code. Architectural decisions → new ADR in `docs/adr/`.
Never silently change an accepted ADR; supersede it with a new one.

## 9. Agent Startup Protocol

1. Read `AGENTS.md`, `docs/development/PROJECT_STATE.md`, `docs/development/HANDOFF.md`, `docs/development/TASKS.md`.
2. Read only the docs relevant to the current task.
3. Run `git branch --show-current`, `git status`, `git log --oneline -10`; inspect uncommitted changes.
4. Identify the current authorized task (TASKS.md status `IN_PROGRESS`, or the next `TODO` the owner approved).
5. Continue from the latest valid checkpoint. Do not restart, regenerate working code, or overwrite uncommitted work.
6. If docs and code disagree, investigate and report before changing either.

## 10. Agent Handoff Protocol

After every meaningful checkpoint (not only at session end):
update `TASKS.md` → `PROJECT_STATE.md` → `HANDOFF.md` → relevant technical docs → ADRs if needed.
Record actual commands and results, remaining work and the exact next action. No secrets in handoff files.

## 11. Definition of Done

Acceptance criteria met · business rules respected · self-reviewed diff · Inkspect review findings on the PR resolved or answered (once Inkspect is set up, SPR-001-T011) · relevant tests written **and executed** ·
build, typecheck and lint pass · security impact evaluated · migrations reviewed · docs, TASKS, PROJECT_STATE, HANDOFF updated.
Clearly separate verified results from assumptions.

### AI review bots

Inkspect (and Codex) review every PR. Inkspect has write access to PR branches for AI fixes, but Auto fix is off; request fixes explicitly.
At startup, check `git log` for commits by review bots on the working branch and record them in HANDOFF.md before continuing.

## 12. Prohibited Actions

- Pushing to GitHub, deploying, or force-pushing without explicit owner approval.
- Destructive git or DB operations (reset --hard, branch deletion, `migrate reset`, DROP) on shared data without approval.
- Committing secrets or real customer data.
- Expanding MVP scope, changing approved technology or accepted ADRs without approval.
- Marking a task DONE without meeting its acceptance criteria.
- Using Pubb as a source of truth or durable bus: it delivers only to connected clients, keeps no history and gives no delivery receipt (ADR-0010).
- Putting `PUBB_APP_SECRET` (or any secret) in `NEXT_PUBLIC_*` variables, client bundles, docs or prompts.
- Creating agent-specific branches or workflows (unless parallel work is requested).

Local commits are allowed only when the owner has authorized them for the session.

## 13. Commands

Requirements: Node.js 22.12+ or 24 LTS, pnpm via Corepack (`corepack enable`), Docker Desktop. Copy `.env.example` to `.env` (git-ignored) and set `POSTGRES_PASSWORD` and the database URLs.

```text
docker compose up -d       # local PostgreSQL 17, Redis 8, Mailpit (127.0.0.1 only)
pnpm install               # install dependencies
pnpm db:generate           # generate the Prisma client (src/generated, not committed)
pnpm db:migrate            # create/apply migrations in development (prisma migrate dev)
pnpm dev                   # dev server on http://localhost:3030
pnpm worker                # background worker (outbox events); run beside pnpm dev
pnpm admin:create --email <e> --name "<n>"  # create a platform admin; prints a set-password link (ADR-0012)
pnpm db:seed               # local test accounts (*@aktiverno.test, password = email); development only
pnpm typecheck             # tsc --noEmit
pnpm lint                  # ESLint (incl. raw-SQL safety rule)
pnpm format:check          # Prettier
pnpm depcruise             # module boundary rules (.dependency-cruiser.cjs)
pnpm test                  # unit tests (Vitest)
pnpm test:integration      # real PostgreSQL; resets the *_test database from TEST_DATABASE_URL
pnpm build                 # prisma generate + next build (standalone output)
pnpm check                 # typecheck + lint + format + depcruise + unit tests
```
