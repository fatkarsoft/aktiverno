# Deployment

Status: **[PROPOSED]**. Nothing is deployed. Target: one cost-effective Linux VPS with Docker Compose (ADR-0007). No Kubernetes in MVP.

## 1. Topology

```mermaid
flowchart TB
    Internet((Internet)) -->|443| PX
    subgraph VPS[Linux VPS]
        PX[Reverse proxy<br/>Caddy or Nginx - TD-020<br/>TLS, HTTP/2, headers]
        subgraph net[private Docker network]
            WEB[web<br/>Next.js standalone<br/>non-root, healthcheck]
            WRK[worker<br/>same image, worker entrypoint]
            MIG[migrate<br/>one-off: prisma migrate deploy]
            PG[(postgres<br/>volume pgdata)]
            RD[(redis<br/>volume redisdata, AOF)]
        end
        BK[backup job<br/>pg_dump → off-site storage]
    end
    PX --> WEB
    WEB --> PG & RD
    WRK --> PG & RD
    MIG --> PG
    BK --> PG
```

- Only the proxy publishes ports (80/443). PostgreSQL and Redis are reachable only on the internal Docker network.
- `web` and `worker` run the same image with different commands; both scale independently later.

## 2. Images

- Multi-stage Dockerfile: `deps` → `build` (Next.js `output: "standalone"`) → `runtime` (`node:<LTS>-alpine` or distroless, TD-002).
- Runtime runs as non-root user, read-only root filesystem where possible, `HEALTHCHECK` hitting `/api/health/live`.
- Graceful shutdown: handle `SIGTERM` (stop accepting requests, finish in-flight, close Prisma/Redis); worker finishes current batch.
- Base images pinned by version (digest in production).

## 3. Environments and Configuration

| Env | Purpose | Notes |
|---|---|---|
| local | Developer machine | `docker compose up -d` for PostgreSQL + Redis; app runs with `pnpm dev`. |
| test/CI | Automated tests | PostgreSQL service / Testcontainers. |
| staging | Pre-production verification | Same compose as prod, separate VPS or same VPS with separate stack (decision later). |
| production | Live | Approval required for every deployment. |

Configuration via environment variables documented in `.env.example` (Sprint 1): `DATABASE_URL`, `REDIS_URL`, `BETTER_AUTH_SECRET`,
`BETTER_AUTH_URL`, `APP_URL`, `EMAIL_*`, `REALTIME_*` (pending), `LOG_LEVEL`, `NODE_ENV`. Production secrets via Docker secrets or a root-only env file outside the repo.

## 4. Database Operations

- Migrations: dedicated `migrate` one-off container running `prisma migrate deploy` before the new `web`/`worker` start. Backup first.
- Backups: nightly `pg_dump` (custom format) + WAL archiving considered later; encrypted and copied off-site; 7 daily / 4 weekly / 6 monthly retention [PROPOSED].
- Restore procedure documented and **tested quarterly** (restore into a scratch container and run smoke queries).
- Never run destructive commands on production without explicit owner approval.

## 5. Observability

- Structured JSON logs (Pino proposed, TD-021) to stdout; Docker log rotation; request ID and organization ID in every log line; PII redaction.
- Health: `/api/health/live` (process up), `/api/health/ready` (DB reachable; Redis degraded-but-ready).
- Metrics/tracing (OpenTelemetry) — FUTURE unless needed earlier.
- Uptime monitoring with an external pinger [PROPOSED].

## 6. CI/CD (proposed, TD-019)

GitHub Actions: CI on every PR (see TESTING_STRATEGY §6). CD: build image → push to GHCR → manual approval → SSH deploy on VPS
(`docker compose pull && docker compose run --rm migrate && docker compose up -d`). Production deploys always require owner approval.

## 7. External Services and Developer Tooling

| Service | Role | Environments | Notes |
|---|---|---|---|
| Pubb (pubb.io) | Realtime refetch notifications (ADR-0010) | one Pubb app per env | Env: `PUBB_APP_ID`, `PUBB_APP_SECRET` (secret), `NEXT_PUBLIC_PUBB_APP_KEY`, `PUBB_WS_HOST`, `PUBB_API_HOST`. Outbound HTTPS from worker and browser WebSocket to `ws.pubb.io` must be allowed (CSP `connect-src`). |
| Inkspect | AI pull request review (dev tooling) | one instance | Compose stack on the owner's PC (Docker Desktop); tunnel (Cloudflare Tunnel proposed) → `localhost:3002` gives the public HTTPS origin and webhook URL; reviews run only while PC + tunnel are up; credentials stay on that PC, never in this repo. |

## 8. Open Deployment Questions

- VPS provider and region (KVKK, latency for Turkey/EU) — TD-014.
- Reverse proxy: Caddy (automatic TLS, simple) vs Nginx (listed in prompt) — TD-020.
- Email provider — TD-009. Off-site backup storage provider.
