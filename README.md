# Aktiverno

> Powering every experience.

Aktiverno is a multi-tenant B2B SaaS platform for tourism activity reservations, resource capacity management
and operational management. It connects activity operators (ATV, horse riding, jeep safari, boat tours, hot air balloons,
rafting and any configurable activity) with authorized sales partners such as travel agencies and hotels.

## Status

**Sprint 1 done — engineering foundation.** Next.js app skeleton, shared kernel, health endpoints, tests and CI. No business features yet; Sprint 2 (identity) is next.
See [`docs/development/PROJECT_STATE.md`](docs/development/PROJECT_STATE.md).

## Documentation

| Area | Document |
|---|---|
| AI agent rules | [AGENTS.md](AGENTS.md) |
| Product | [PRODUCT_REQUIREMENTS](docs/PRODUCT_REQUIREMENTS.md) · [FUNCTIONAL_REQUIREMENTS](docs/FUNCTIONAL_REQUIREMENTS.md) · [BUSINESS_RULES](docs/BUSINESS_RULES.md) |
| Architecture | [ARCHITECTURE](docs/ARCHITECTURE.md) · [DATABASE_DESIGN](docs/DATABASE_DESIGN.md) · [API_CONTRACT](docs/API_CONTRACT.md) · [ADRs](docs/adr/README.md) |
| Quality | [SECURITY](docs/SECURITY.md) · [TESTING_STRATEGY](docs/TESTING_STRATEGY.md) · [UI_GUIDELINES](docs/UI_GUIDELINES.md) · [DEPLOYMENT](docs/DEPLOYMENT.md) |
| Delivery | [ROADMAP](docs/development/ROADMAP.md) · [TASKS](docs/development/TASKS.md) · [HANDOFF](docs/development/HANDOFF.md) · [TECHNOLOGY_DECISIONS](docs/development/TECHNOLOGY_DECISIONS.md) · [CHANGELOG](docs/development/CHANGELOG.md) |

## Technology (approved)

Next.js · TypeScript (proposed) · Better Auth · PostgreSQL · Prisma · Redis · Untitled UI React (free, MIT) · Tailwind CSS · Docker · REST/OpenAPI · Pubb (realtime).
AI pull request review: Inkspect (self-hosted).

## Getting started

Requires Node.js 22.12+ (or 24 LTS), Docker Desktop and pnpm via Corepack.

```sh
corepack enable
cp .env.example .env              # PowerShell: Copy-Item .env.example .env — then set POSTGRES_PASSWORD and the URLs
docker compose up -d              # PostgreSQL, Redis, Mailpit on 127.0.0.1
pnpm install
pnpm db:generate
pnpm db:migrate
pnpm dev                          # http://localhost:3030, health: /api/health/ready
```

All commands: [AGENTS.md §13](AGENTS.md#13-commands).

## Opening the dev server through a tunnel

To show the local app to someone outside (ngrok, Cloudflare quick tunnel):

1. Start the tunnel to port 3030, e.g. `cloudflared tunnel --url http://localhost:3030`.
2. Set `BETTER_AUTH_URL` in `.env` to the tunnel's `https://…` address and restart `pnpm dev`. `next.config.ts` then
   allows that host. In development http://localhost:3030 keeps working too (`appOrigins`); links in emails use the
   tunnel address.
3. Change the test accounts' passwords first: seeded passwords equal the email addresses.

