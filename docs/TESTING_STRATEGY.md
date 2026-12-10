# Testing Strategy

Status: **[PROPOSED]**. Tooling decisions in TECHNOLOGY_DECISIONS.md (Vitest TD-016, Testcontainers TD-017, Playwright TD-018).

## 1. Principles

- Tests are part of every task's Definition of Done. Untested code is not done.
- Business invariants (capacity, tenant isolation, authorization) are tested against **real PostgreSQL**, never only mocks.
- Report only executed results. Record command + outcome in HANDOFF.md.

## 2. Test Levels

| Level | Scope | Tooling | Runs |
|---|---|---|---|
| Unit | Domain rules: requirement calculation, peak usage sweep, state machine, price resolution, recurrence expansion, time zone handling | Vitest | every commit (fast, no I/O) |
| Integration | Use cases + Prisma/raw SQL against PostgreSQL in Docker (Testcontainers or compose service) | Vitest + Testcontainers | every PR |
| Concurrency | Parallel booking/modify/cancel/capacity-change against the same pool; assert invariant BR-CAP-01 | Vitest + real PostgreSQL, N parallel connections | every PR touching `reservations`, nightly |
| API | Route handlers end-to-end in-process: auth, validation, problem details, idempotency, tenant isolation, permission matrix | Vitest (+ test HTTP client) | every PR |
| Architecture | Module boundary and cycle rules | dependency-cruiser | every PR |
| E2E | Critical user journeys in the browser | Playwright | before merge to main / nightly |
| Security | Tenant-isolation matrix, authz matrix, rate limit, headers; dependency audit | Vitest + CI scanners | every PR |

## 3. Priority Test Catalogue

1. Booking creation happy path (auto-confirm and manual-confirm).
2. Overbooking prevention: `N` concurrent requests for capacity `C` (e.g. 50 requests × 1 seat on 20 seats) → exactly `C` succeed, others `409`, DB invariant holds.
3. Shared pool across two activities with overlapping occupancy windows and buffers.
4. Modification: move the start time / increase the resource count atomically; failure leaves the booking unchanged.
5. Cancellation releases capacity; concurrent cancel + book on last seat.
6. Capacity reduction / unavailability conflicting with bookings → rejected with conflict list.
7. Pending hold expiry vs confirmation race.
8. Idempotency: duplicate key, parallel duplicate key, different payload with same key.
9. Tenant isolation: for every endpoint, a user of org B cannot read/modify org A data (404).
10. Authorization matrix: each role × each permission-protected endpoint.
11. Partnership state enforcement (suspended partner cannot book/modify).
12. Outbox: event written in the same transaction; dispatcher retries, idempotent consumers, no event on rollback.
13. Unit assignment exclusion constraint.
14. Time zones / DST for start-time computation.

## 4. Concurrency Test Design

- Seed: one operator, one pool (`quantity = 20`), one activity selling it (fixtures: `tests/integration/fixtures.ts`).
- Fire `N = 50` booking requests in parallel via `Promise.all` over separate DB connections (pool size ≥ N or batches), each through the real use case.
- Assert: successful count × seats ≤ 20; `Σ active allocations ≤ 20` via SQL; no deadlock errors leaked; every failure is `CAPACITY_EXCEEDED`.
- Repeat with mixed operations (book/cancel/modify/reduce capacity) and randomized seeds; run multiple iterations in CI nightly.

## 5. Test Data and Environments

- Factories per module (builder functions), no shared mutable fixtures.
- Each integration test file uses a fresh database (template DB clone) or transaction rollback where locking semantics permit (concurrency tests need committed data → separate DB).
- No real personal data in fixtures.

## 6. CI Gates (proposed, TD-019 GitHub Actions)

`typecheck` → `lint` → `unit` → `architecture` → `integration + concurrency (PostgreSQL service)` → `build` → `e2e (nightly / main)`.
Every PR is also reviewed by **Inkspect** (self-hosted AI code review via GitHub App, TD-031); its findings are fixed or answered before merge,
but it complements — never replaces — tests and the owner's review.
Coverage is reported but not used as the only gate; critical modules (`reservations`, `organizations`) target ≥ 90 % branch coverage on domain code.
