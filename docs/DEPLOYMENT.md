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
- `web` and `worker` run the same image with different commands (`node server.js` / `node worker.mjs`); both scale independently later.
  The worker needs the same environment as the web (database, SMTP, auth URL for links); several workers may run (SKIP LOCKED).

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
- First platform admin (ADR-0012, no public sign-up): `docker compose run --rm web node create-platform-admin.mjs --email … --name …`
  prints a one-time set-password link (7 days). Locally: `pnpm admin:create --email … --name …`.
- Backups: nightly `pg_dump` (custom format) + WAL archiving considered later; encrypted and copied off-site; 7 daily / 4 weekly / 6 monthly retention [PROPOSED].
- Restore procedure documented and **tested quarterly** (restore into a scratch container and run smoke queries).
- Never run destructive commands on production without explicit owner approval.

## 5. Reverse Proxy Requirements

- Overwrite `X-Forwarded-For` with the real client address (do not append client-supplied values) and set `X-Forwarded-Proto`/`Host`;
  auth rate limits key on this IP (docs/SECURITY.md §1).
- Redis must be reachable by `web` for shared rate-limit counters (`REDIS_URL`); without it each instance limits in memory.

## 6. Observability

- Structured JSON logs (Pino proposed, TD-021) to stdout; Docker log rotation; request ID and organization ID in every log line; PII redaction.
- Health: `/api/health/live` (process up), `/api/health/ready` (DB reachable; Redis degraded-but-ready).
- Metrics/tracing (OpenTelemetry) — FUTURE unless needed earlier.
- Uptime monitoring with an external pinger [PROPOSED].

## 7. CI/CD (proposed, TD-019)

GitHub Actions: CI on every PR (see TESTING_STRATEGY §6). CD: build image → push to GHCR → manual approval → SSH deploy on VPS
(`docker compose pull && docker compose run --rm migrate && docker compose up -d`). Production deploys always require owner approval.

## 8. External Services and Developer Tooling

| Service | Role | Environments | Notes |
|---|---|---|---|
| Pubb (pubb.io) | Realtime refetch notifications (ADR-0010) | one Pubb app per env | Env: `PUBB_APP_ID`, `PUBB_APP_SECRET` (secret), `NEXT_PUBLIC_PUBB_APP_KEY`, `NEXT_PUBLIC_PUBB_WS_HOST`, `PUBB_API_HOST`. Outbound HTTPS from worker and browser WebSocket to `ws.pubb.io` must be allowed (CSP `connect-src`). |
| Inkspect | AI pull request review (dev tooling) | one instance | Compose stack on the owner's PC (Docker Desktop); ngrok tunnel → `localhost:3002` gives the public HTTPS origin and webhook URL; reviews run only while PC + tunnel are up; credentials stay on that PC, never in this repo. See §9. |

## 9. Inkspect Setup (developer tooling, installed 2026-12-08)

Inkspect is not part of the Aktiverno runtime. It reviews pull requests on `fatkarsoft/aktiverno`. Source: https://github.com/inkspect-code-review/inkspect
(`docs/installation.md`, `docs/agent-install.md`). No Inkspect secrets are stored in this repository.

| Item | Value |
|---|---|
| Location | Owner's Windows PC, `C:\Github Projects\inkspect` (distribution commit `c3e59f4`), Docker Desktop with Linux containers |
| Public origin | ngrok free static domain → `http://localhost:3002` (only this port is exposed) |
| Sign-in | GitHub, via the same GitHub App used for repository access (`GITHUB_APP_CLIENT_*` left empty) |
| GitHub App | `aktiverno-inkspect`, installed only on `fatkarsoft/aktiverno` |
| GitHub App permissions | Checks RW, Contents RW (granted 2026-12-08 for AI fixes; Auto fix stays off), Metadata R, Pull requests RW, Account email R; events: check run, issue comment, pull request, PR review comment |
| Other reviewers on the repo | Inkspect Cloud app (`inkspectsi[bot]`) and Codex (`chatgpt-codex-connector[bot]`) also review PRs (installed by the owner) |
| GitHub App URLs | Redirect URIs `<origin>/api/github/callback` and `<origin>/api/auth/callback/github`; Setup URL `<origin>/api/github/setup` (redirect on update); webhook `<origin>/api/webhooks/github` with `config/github-webhook-secret` |
| AI provider | `INKSPECT_AI_PROVIDER=inkspect` (Inkspect Cloud API key; usage billed to Cloud AI credits; no AWS) |
| Realtime | Separate Pubb app for Inkspect (not the Aktiverno apps) |

Operations:

```powershell
# start (Docker Desktop running), then start the tunnel in a second window
cd "C:\Github Projects\inkspect"
docker compose up -d --wait
ngrok http 3002 --url=https://<static-domain>
# status / logs
docker compose ps
docker compose logs --tail=100 configure migrate api web engine activate
# stop (keeps data) — never use `down --volumes`
docker compose down
```

Known issues:
- Docker Compose 2.29.2 failed with `failed to get build context api_runtime: ... service:api`; updating Docker Desktop fixed it.
- 2026-12-08: local indexing failed with engine code `retrieval.invalid` (visible only in `/state/index-*/usage.jsonl` inside the `engine`
  container; services log nothing). Cause: the pinned engine accepts plain-http Qdrant only on a loopback host, but Inkspect's `compose.yaml`
  sets `INKSPECT_QDRANT_URL=http://qdrant:6333`. Workaround: untracked `compose.override.yaml` in the Inkspect checkout that runs `qdrant`
  with `network_mode: service:api` and sets the engine's `INKSPECT_QDRANT_URL=http://127.0.0.1:6333`. After that the repository indexed
  (91 chunks at `851ed17`). Remove the override once fixed upstream.
- PowerShell 5.1 strips double quotes inside arguments passed to `docker compose exec ... sh -c '...'`; pipe a script file instead:
  `Get-Content script.sh -Raw | docker compose exec -T engine sh`.
- If the ngrok domain changes, update `BETTER_AUTH_URL` in Inkspect's `.env` and every URL of the GitHub App, then `docker compose up -d`.

## 10. Open Deployment Questions

- VPS provider and region (KVKK, latency for Turkey/EU) — TD-014.
- Reverse proxy: Caddy (automatic TLS, simple) vs Nginx (listed in prompt) — TD-020.
- Email provider — TD-009. Off-site backup storage provider.
