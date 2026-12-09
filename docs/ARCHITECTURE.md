# Architecture

Status: **[PROPOSED]** — pending owner approval at the end of Phase 0. Key decisions are recorded as ADRs in `docs/adr/`.

## 1. Overview

Aktiverno is an **API-first modular monolith**: one Next.js (TypeScript) codebase, one PostgreSQL database, deployed as
one web process plus one background worker process built from the same image (ADR-0001, ADR-0006).

```mermaid
flowchart LR
    subgraph Clients
        WEB[Web app<br/>Next.js + Untitled UI]
        MOB[Mobile app<br/>FUTURE]
        EXT[External API clients<br/>FUTURE]
    end

    subgraph VPS[Linux VPS - Docker Compose]
        RP[Reverse proxy<br/>TLS, gzip]
        subgraph APP[Next.js application container]
            UI[App Router pages<br/>Server Components]
            API[Route Handlers<br/>/api/v1/*]
            AUTH[Better Auth<br/>/api/auth/*]
            MOD[Business modules<br/>application + domain]
        end
        WRK[Worker container<br/>outbox, holds, sessions, email]
        PG[(PostgreSQL<br/>source of truth)]
        RD[(Redis<br/>rate limit, cache)]
    end

    RT[Pubb realtime<br/>pubb.io - WebSocket]
    MAIL[Email provider<br/>PENDING]

    WEB --> RP --> UI & API & AUTH
    MOB -.-> RP
    EXT -.-> RP
    UI --> MOD
    API --> MOD
    AUTH --> PG
    MOD --> PG
    MOD --> RD
    WRK --> PG
    WRK -.-> RT
    WRK --> MAIL
    RT -.-> WEB
```

## 2. Layering

```mermaid
flowchart TB
    subgraph Delivery[Delivery - framework-specific]
        RH[Route Handlers /api/v1]
        SA[Server Actions - web only]
        RSC[Server Components - read only]
        JOB[Worker jobs]
    end
    subgraph Application[Application - use cases]
        UC[Commands and queries<br/>authorization, transactions, events]
    end
    subgraph Domain[Domain - pure TypeScript]
        DM[Entities, value objects, rules,<br/>state machines, domain errors]
    end
    subgraph Infra[Infrastructure]
        DB[Prisma repositories, raw SQL]
        EX[Redis, email, realtime adapters]
    end
    RH & SA & RSC & JOB --> UC
    UC --> DM
    UC --> DB & EX
    DB --> DM
```

Rules:
- `domain/` has no imports from Next.js, React, Prisma or Node I/O. It is unit-testable in isolation.
- `application/` exposes use cases as plain async functions taking `(ctx: RequestContext, input, deps)`. It owns transactions, permission checks and event emission.
- Delivery adapters are thin: parse → validate → call use case → map result/error. Web pages (Server Components) call application **queries** directly — no HTTP round trip to our own API.
- Mobile and external clients use the same use cases through `/api/v1`. Server Actions are an additional web adapter, never the only path.

### RequestContext

Built once per request on the server from the Better Auth session (or API token in the future):

```ts
type RequestContext = {
  requestId: string;
  userId: string;
  organizationId: string;          // active organization, from session — never from client input
  kind: 'PROVIDER' | 'AGENCY'; // ADR-0012
  permissions: Set<Permission>;
  isPlatformAdmin: boolean;
  locale: 'tr' | 'en';
};
```

## 3. Modules (bounded contexts)

Final proposed boundaries, adjusted from the initial list so that the overbooking invariant lives inside one module (ADR-0002):

| Module | Owns | Depends on (contracts only) |
|---|---|---|
| `identity` | Better Auth integration: users, sessions, accounts, verification, platform-admin flag | — |
| `organizations` | Organizations, kinds (provider/agency), memberships, invitations, roles → permissions, active organization, **authorization contract** | identity |
| `partnerships` | Operator ↔ partner relationships, allowed activities, assigned price list | organizations |
| `catalog` | Activity types, activities, participant categories, durations, buffers, booking policies | organizations |
| `pricing` | Price lists, prices, partner price list assignment, price quotes | organizations, catalog |
| `reservations` | **Resource pools, units, unavailability, schedules, sessions, availability, bookings, allocations, unit assignments** | organizations, partnerships, catalog, pricing |
| `notifications` | Email templates and sending, in-app notifications (event consumer) | organizations (recipients) |
| `reporting` | Read-only reporting queries and exports | reads module read-models via contracts / reporting views. **S12:** the MVP reports read only bookings, sessions and allocations, so they live in `reservations/application/reports.ts` behind its contracts; a separate module (read replica) when reporting outgrows that |
| `subscriptions` | Plans and organization subscription status (manual in MVP) | organizations |
| `audit` | Append-only audit log (write API used by all modules inside their transaction) | — |
| `platform-admin` | Admin use cases composing other modules' contracts | organizations, subscriptions, audit |

Why `resources`, `scheduling` and `bookings` were merged into `reservations`: availability = pool quantity − unavailability −
overlapping allocations. Splitting them creates either a circular dependency (capacity reduction must check bookings; bookings
must read capacity) or a cross-module transaction. One module keeps the invariant local. Internally it is organized in sub-folders
(`resources/`, `sessions/`, `bookings/`, `availability/`) and can be split later if the invariant is redesigned.

Finance (payments, settlements, invoicing) is **FUTURE**; MVP only stores price snapshots and produces receivable reports.

```mermaid
flowchart LR
    identity
    organizations --> identity
    partnerships --> organizations
    catalog --> organizations
    pricing --> organizations
    pricing --> catalog
    reservations --> organizations
    reservations --> partnerships
    reservations --> catalog
    reservations --> pricing
    notifications --> organizations
    subscriptions --> organizations
    platformadmin[platform-admin] --> organizations
    platformadmin --> subscriptions
    reporting -. read models .-> reservations
    reporting -. read models .-> catalog
    audit
    notifications -. events .-> reservations
    notifications -. events .-> partnerships
```

`audit` and `shared` are used by all modules and depend on nothing (not drawn).

### Module layout

```text
src/modules/<module>/
├── contracts/        # public API: exported types, use-case facade, event types (the ONLY importable path)
├── application/      # use cases (commands/queries)
├── domain/           # entities, value objects, rules, errors
├── infrastructure/   # Prisma/SQL persistence, adapters
└── index.ts          # re-exports contracts only
```

Folders are created only when they have content (no empty scaffolding). Tests live next to code (`*.test.ts`) and in `tests/`
for cross-module integration/E2E.

### Cross-module communication

- **Synchronous**: call another module's contract function (in-process). Cross-module writes that must be atomic share the
  same transaction via a transaction-scoped client passed in `deps` (Unit of Work). This is allowed only for `audit` and the
  outbox; other cross-module writes go through events.
- **Asynchronous**: domain events are written to the **transactional outbox** (same transaction as the business change)
  and dispatched by the worker to in-process handlers (notifications, realtime fan-out) — ADR-0005.
- Enforcement: dependency-cruiser rules in CI (TD-010) forbid imports into another module's non-contract folders and cycles.

## 4. Proposed Repository Structure

```text
aktiverno/
├── AGENTS.md  CLAUDE.md  README.md
├── docs/
├── prisma/
│   ├── schema/                 # multi-file Prisma schema, one file per module
│   └── migrations/
├── src/
│   ├── app/
│   │   ├── (auth)/             # sign-in, sign-up, password reset, email verification
│   │   ├── (app)/              # authenticated workspace (provider/agency by kind)
│   │   ├── admin/              # platform administration
│   │   └── api/
│   │       ├── auth/[...all]/  # Better Auth handler
│   │       ├── v1/             # versioned REST API
│   │       └── health/
│   ├── modules/                # business modules (see §3)
│   ├── infrastructure/         # db client, auth config, redis, logger, outbox dispatcher, realtime adapter
│   ├── config/                 # validated server environment (env.ts)
│   ├── generated/              # Prisma client (generated, not committed)
│   ├── shared/                 # kernel: ids, errors, money, pagination, RequestContext, request ID, problem details
│   ├── ui/                     # Untitled UI components (copied source) + app-level shared components
│   ├── features/               # web feature UI (forms, tables) composed per screen
│   ├── i18n/                   # Turkish message catalogue (tr.json)
│   └── worker/                 # worker entrypoint and job registry
├── tests/                      # integration, concurrency, e2e
├── docker/                     # Dockerfiles, proxy config
├── docker-compose.yml          # local dev (PostgreSQL, Redis)
└── .env.example
```

Differences from the initial proposal: `components/` + `hooks/` + `providers/` + `styles/` consolidated into `ui/` and `features/`
until there is enough code to justify more folders; no locale URL segment — the language comes from a cookie/`Accept-Language` (TD-012); `worker/` added; `scheduling`,
`resources`, `bookings` merged into `reservations`; `activities` named `catalog`.

## 5. Consistency and Concurrency (summary)

Detailed in `DATABASE_DESIGN.md` §5 and ADR-0004.

- Booking create/modify/cancel run in a single PostgreSQL transaction (READ COMMITTED).
- The transaction locks the affected **resource pool rows** (`SELECT … FOR UPDATE`, ordered by ID to avoid deadlocks) and the
  session row, recomputes overlapping allocations, and inserts allocations only if BR-CAP-01 holds.
- Unit assignments are additionally protected by a PostgreSQL exclusion constraint on `(resource_unit_id, occupancy tstzrange)`.
- Idempotency keys are stored with a unique constraint and written in the same transaction.
- Redis/realtime are notified **after commit** (via outbox) and only tell clients to refetch.

## 6. Background Worker

Single Node.js process from the same codebase (ADR-0006). Jobs:

| Job | Trigger | Mechanism |
|---|---|---|
| Outbox dispatch | every few seconds | `SELECT … FOR UPDATE SKIP LOCKED` batch from `outbox_events` |
| Pending hold expiry | every minute | expire `PENDING` bookings past `hold_expires_at` (same locking path as cancel) |
| Session materialization | daily + on schedule change | generate sessions for the rolling horizon |
| Email sending | outbox event handler | provider adapter (TD-009) |
| Cleanup | daily | expired idempotency keys, sessions, invitations |

No BullMQ in MVP; PostgreSQL-backed polling is sufficient and avoids a second source of job truth (TD-007).

## 7. Realtime

- Goal: tell connected clients "availability for session X changed — refetch".
- Provider: **Pubb** (pubb.io), approved by the owner (ADR-0010). Verified facts (2026-12-07): WebSocket for clients, HTTP publish API for servers,
  public / private / presence channels, MIT-licensed JS SDK `@pubb/sdk` (0.3.0; `@pubb/sdk/server` for publishing and channel signing, Node ≥ 22),
  10 KiB payload limit, publish accepts an `Idempotency-Key`. Pubb **does not store history and only delivers to currently connected subscribers**;
  HTTP 202 means accepted, not delivered.
- Flow: use case commits business change + outbox event → worker dispatches the event → `RealtimePublisher` (Pubb adapter) triggers
  `availability.changed` / `booking.changed` with IDs only, using the outbox event ID as idempotency key → clients refetch from `/api/v1`.
- Channels: `private-org-{organizationId}` per organization. The browser subscribes via our `POST /api/realtime/auth` endpoint, which
  verifies the Better Auth session and membership of that organization before signing (`authenticatePrivateChannel`). Partners receive
  availability hints for operators only through their own organization channel (the worker fans out to partner org channels of ACTIVE partnerships).
- Clients refetch on reconnect and also keep a slow polling fallback, because missed events are not replayed.
- Messages never carry capacity numbers, prices or guest data. Pubb failure never blocks a booking.
- One public channel: `notifications` for platform-wide announcements (event `message.sent`, payload `{ message }`), published only by
  platform admins through a server-side, authorized use case. It never carries tenant, booking or personal data.
  All tenant data uses private channels. Presence channels: FUTURE (e.g. "who is editing this booking").

## 8. Caching (Redis)

| Use | MVP | Notes |
|---|---|---|
| Rate limiting | Yes (auth since Sprint 2) | Fixed window per IP and per hashed email for `/api/auth/*`; in-process fallback when Redis is down. API limits follow with business endpoints. See SECURITY.md §1. |
| Better Auth secondary storage | Optional | Only if session lookup becomes a bottleneck (TD-008). |
| Availability cache | No (YAGNI) | Add only with measurements; keyed `avl:{orgId}:{activityId}:{date}`, TTL ≤ 10 s, invalidated by outbox events. |
| Job queue | No | See §6. |

Key convention: `akt:{env}:{module}:{organizationId}:{purpose}:{id}`. Every tenant-related key includes the organization ID.
Redis failure must never block booking writes; the app degrades to no-cache and in-memory/DB rate limiting fallback.

## 9. Future Microservice Extraction

Each module owns its tables, exposes contracts and communicates by events, so extraction means: move tables to a new database,
replace in-process contract calls with HTTP/gRPC clients, and replace in-process event dispatch with a broker.
Most likely first candidates: `notifications`, `reporting` (read replica), later `catalog`. `reservations` stays together.

## 10. Internationalization

- Locale segment in URLs (`/tr/...`, `/en/...`), user preference and organization default.
- UI messages in `src/i18n/messages/tr.json` (`next-intl`, TD-012); Turkish only (ADR-0012).
- Business content (activity names/descriptions) is plain Turkish text; time zone and currency are constants (`src/shared/locale.ts`).
- API errors return a stable `code`; clients translate. `detail` uses `Accept-Language`.
