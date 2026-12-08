# ADR-0006: Background Worker without a Queue Broker in MVP

## Status
Proposed (2026-12-07)

## Context
Needed jobs: outbox dispatch, pending-hold expiry, session materialization, emails, cleanup. BullMQ is a candidate.

## Decision
A separate Node.js worker process from the same codebase/image, polling PostgreSQL with `SKIP LOCKED` for outbox and due jobs, plus
simple interval schedules. Safe to run multiple instances. BullMQ is not added in MVP.

## Alternatives
- BullMQ on Redis: good tooling, but introduces a second job source of truth and makes Redis critical. Revisit if job volume/latency requires it.
- Running jobs inside the Next.js process: rejected — lifecycle tied to web requests and serverless-style behavior.

## Consequences
+ No new dependency; jobs are transactional with business data.
− Polling load on PostgreSQL (small at MVP scale); custom scheduling code kept minimal.

## Implementation (SPR-003-T008, 2026-12-08)
- `src/worker/index.ts`: polling loop (`WORKER_POLL_MS`, default 2 s), drains while there is work, stops after the current batch on
  SIGTERM/SIGINT; `--once` runs a single batch (CI check). Bundled with esbuild into `dist/worker.mjs` (TD-033); the image runs
  it as `node worker.mjs`. Development: `pnpm worker`.
