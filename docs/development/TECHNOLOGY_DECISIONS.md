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
| Pubb (pubb.io) | APPROVED (owner, 2026-12-07) | "Pub.io" in the original brief = **Pubb**. Hosted realtime service: WebSocket clients (`wss://ws.pubb.io`), HTTP publish `POST https://api.pubb.io/api/apps/{APP_ID}/events` (Bearer app secret, 202 = accepted), public/private/presence channels, `Idempotency-Key` on publish, 10 KiB payload, up to 100 channels per publish. **No message history; delivery only to connected subscribers; no delivery receipt.** JS SDK `@pubb/sdk` 0.3.0 on npm, MIT, zero runtime deps, ESM+CJS, Node ≥ 22, server entry `@pubb/sdk/server` (pubbio/sdk-js). Plans: Free (100 connections, 1M msgs/mo), Starter $9 (500), Pro $29 (2,000), Scale $79 (10,000). Not stated publicly: data location, SLA, self-hosting — see TD-032. Design: ADR-0010. Added in S9 (2026-12-09): `@pubb/sdk` **0.3.0 pinned exactly** (MIT, verified on npm); server uses `@pubb/sdk/server` only for channel signing, publishing goes through the HTTP API (idempotency key). |
| Inkspect | APPROVED (owner, 2026-12-07) | Self-hosted AI pull-request code review (github.com/inkspect-code-review/inkspect, MIT). Docker Compose stack: dashboard, API, Rust review engine, workers, PostgreSQL, Qdrant. Needs a GitHub App + webhook, model access (AWS credentials/region by default, or Inkspect's own provider via `INKSPECT_API_KEY`), model + budget config, HTTPS origin, SMTP or GitHub OAuth. Dev-tooling only — not part of the Aktiverno runtime. See TD-031. |
| Untitled UI React (free) | APPROVED — in use (Sprint 2) | Open-source components MIT-licensed. Copied from `github.com/untitleduico/react` @ `bff7606` into `src/ui/` (license in `src/ui/LICENSE-untitledui.txt`): buttons, input, checkbox, dropdown, avatar, radio, toggle, tooltip, featured icon, theme CSS. Runtime deps: react-aria-components 1.23.0 (Apache-2.0), tailwind-merge 3.7.3 (MIT), @untitledui/icons 0.0.23 (MIT), next-themes 0.4.6 (MIT, light/dark), @fontsource-variable/inter 5.3.1 (OFL-1.1, self-hosted Inter, no Google Fonts request). Dev: tailwindcss-react-aria-components 2.2.0 (Apache-2.0), tailwindcss-animate 1.0.7 (MIT). PRO components/pages are separately licensed → not used. |
| Tailwind CSS | APPROVED — in use (Sprint 2) | 4.3.5 with `@tailwindcss/postcss` 4.3.5 (MIT). |
| Docker | APPROVED | Compose for local and VPS (ADR-0007). |
| REST + OpenAPI | APPROVED | OpenAPI 3.1 generated from schemas (TD-029). |

## 2. Decision Register

| ID | Topic | Status | Proposal / notes |
|---|---|---|---|
| TD-001 | Realtime provider identity | **RESOLVED** (2026-12-07) | Owner confirmed **Pubb** (pubb.io, github.com/pubbio). Verified capabilities in §1; integration design ADR-0010. |
| TD-002 | Node.js runtime + base image | DECIDED (Sprint 1) | Docker/CI: Node.js 24 LTS, `node:24-alpine`. Local dev: Node 22.12+ or 24 (`engines`). Next 16.5 needs ≥ 20.9, Prisma 7.10 `^20.19 \|\| ^22.12 \|\| >=24`, Vitest 5 `^22.12 \|\| ^24`. |
| TD-003 | PostgreSQL version | DECIDED (Sprint 1) | `postgres:17-alpine` locally (Compose) and in CI. Agent cloud sandbox runs integration tests on PostgreSQL 16 (no Docker there). |
| TD-004 | Package manager | APPROVED (owner, 2026-12-08) | **pnpm** 10.28.0 pinned via `packageManager`; `corepack enable` on dev machines. Build scripts allowed only for listed packages (`pnpm.onlyBuiltDependencies`). |
| TD-005 | Zod (validation) | ADOPTED (Sprint 1) | zod 4.6.7, MIT. Validation + OpenAPI schemas via built-in `z.toJSONSchema`. |
| TD-006 | Mobile/API authentication | PENDING (future) | Better Auth bearer / JWT plugins or Expo plugin; decide before mobile work. Web uses cookies. |
| TD-007 | BullMQ | DEFERRED | See ADR-0006. Revisit on job volume. |
| TD-008 | Better Auth secondary storage in Redis | DEFERRED | Only if session lookups become a bottleneck. |
| TD-009 | Email provider | PENDING (transport decided) | Code sends via SMTP (nodemailer), so any provider with SMTP works (SES, Resend, Postmark…). Dev: Mailpit (`smtp://127.0.0.1:1025`, inbox http://127.0.0.1:8025). Production provider choice still open (cost, KVKK). |
| TD-010 | dependency-cruiser | ADOPTED (Sprint 1) | 18.9.0, MIT. Rules in `.dependency-cruiser.cjs`; verified to fail on deliberate violations. |
| TD-011 | ID strategy | ADOPTED (Sprint 1) | UUID v7 generated in app by `src/shared/ids.ts` (RFC 9562, monotonic, no dependency). |
| TD-012 | i18n library | ADOPTED (Sprint 2, owner approved 2026-12-08) | `next-intl` 4.16.4 (MIT), ICU messages in `src/i18n/messages/tr.json`, type-checked keys. **Turkish only** since ADR-0012 (owner, 2026-12-08): English catalogue, language switcher and per-organization locale removed; locale, time zone and currency are constants in `src/shared/locale.ts`. Kept so another language is a catalogue change. |
| TD-013 | DB roles and RLS | PROPOSED / DEFERRED | Separate migration vs app roles; revoke UPDATE/DELETE on `audit_log` for app role. RLS deferred (ADR-0003). |
| TD-014 | Hosting provider & region | PENDING — owner | KVKK cross-border transfer implications (Turkey vs EU). |
| TD-015 | Calendar / scheduler UI | DECIDED (S10, 2026-12-09): custom week grid on Untitled UI tokens, no calendar library | The booking calendar is a Monday–Sunday grid of booking cards (server-rendered, filters in the URL). No new dependency or license risk. Revisit (FullCalendar standard MIT plugins only; its scheduler plugins are commercial) if drag-and-drop or resource timelines are needed. |
| TD-016 | Vitest | ADOPTED (Sprint 1) | 5.1.2, MIT. Projects `unit` and `integration`. |
| TD-017 | Testcontainers | REJECTED for now (Sprint 1) | Integration tests use the Compose/CI PostgreSQL server: a `*_test` database is dropped, recreated and migrated per run (`tests/integration/global-setup.ts`). No extra dependency; works on Windows with Docker Desktop. |
| TD-018 | Playwright | PROPOSED — later | E2E. Apache-2.0. Start at first vertical slice with UI. |
| TD-019 | GitHub Actions | PROPOSED | CI pipeline per TESTING_STRATEGY §6. Free minutes for private repos are limited — monitor. AI review is done by Inkspect (GitHub App), not by an Actions step. |
| TD-020 | Reverse proxy | PENDING | Caddy (automatic HTTPS, small config) vs Nginx (in the prompt's list, widely known). Recommendation: Caddy for MVP simplicity. |
| TD-021 | Pino | ADOPTED (Sprint 1) | pino 10.4.0, MIT. Redaction list in `src/infrastructure/logging/logger.ts`. |
| TD-022 | TanStack Query | PROPOSED — when client data fetching starts | Polling/refetch for availability, cache invalidation. MIT. |
| TD-023 | React Hook Form | DEFERRED | Auth forms are small and use native forms + React Aria validation; revisit for large business forms. MIT. |
| TD-024 | TanStack Table | PROPOSED — first data tables | Headless; pairs with Untitled UI table styles. MIT. |
| TD-025 | Zustand | DEFERRED | No global client state need identified. |
| TD-026 | Recharts | DEFERRED → Reporting sprint | Check whether Untitled UI free charts (built on Recharts) suffice. MIT. |
| TD-027 | OpenTelemetry | DEFERRED | Logs + health checks are enough for MVP. |
| TD-028 | TypeScript | APPROVED (owner, 2026-12-08) | **TypeScript 6.0.3** (last JS-based compiler). TS 7 (native) rejected for now: `eslint-config-next` 16.5 requires `typescript <6.1`. Strict + `noUncheckedIndexedAccess`. |
| TD-029 | OpenAPI generation | ADOPTED (Sprint 1) | No library: OpenAPI 3.1 document built in `src/infrastructure/openapi/document.ts` with Zod 4 `z.toJSONSchema` (draft 2020-12), served at `/api/v1/openapi.json`. Revisit if path definitions grow large. |
| TD-030 | Redis distribution/license | APPROVED (owner, 2026-12-08) | Redis, `redis:8-alpine`. Client: `redis` 6.4.0 (node-redis, MIT) for rate limiting (Sprint 2); readiness keeps the small RESP probe. |
| TD-031 | Inkspect setup | DECIDED (owner): run **locally** with Docker Desktop | GitHub must reach the webhook (`/api/webhooks/github`) and Inkspect needs a public HTTPS origin (`BETTER_AUTH_URL`) → expose the local port (default 3002) through a tunnel (Cloudflare Tunnel proposed; ngrok alternative). Reviews only run while the PC, Docker and tunnel are up. Still needed: GitHub App on `fatkarsoft/aktiverno`, sign-in method (GitHub OAuth proposed), model provider (AWS region/models) + review budget, optional separate Pubb app for its live UI. Source code is sent to the model provider. Task SPR-001-T011. |
| TD-032 | Pubb operational details | Plan: owner has the full plan (2026-12-07) | Dev app created by owner: App ID `de76d281-9cb4-4996-b6fe-fa15bbad8218` (public key in `.env.example`; secret only in local `.env`). One Pubb app per environment: `aktiverno-staging` / `aktiverno-prod` before deployment (optional `inkspect`). Credentials go only into local/server env files, never into the repo or chat. Still open: data location/region and DPA (KVKK) — ask Pubb. Webhooks not needed. |

## 3. Installed Versions (Sprint 1, verified on npm 2026-12-08)

Mobile M1 (TD-034 follow-up; SPR-015-T009 widened the set to the outline icons the screens use, generated from the npm package): use MIT Heroicons 2.2.0 outline paths in `react-native-svg` (license shipped in `mobile/LICENSE-heroicons`). The installed Untitled UI icons package has redistribution restrictions in its license file. Generate mobile GET response types at development time with `json-schema-to-typescript` 15.0.4 (MIT, Node >=16), using the schemas emitted by the existing OpenAPI builder.

| Package | Version | Notes |
|---|---|---|
| next / eslint-config-next | 16.5.1 | `output: "standalone"` |
| react / react-dom | 19.3.1 | |
| typescript | 6.0.3 | see TD-028 |
| @prisma/client / @prisma/adapter-pg / prisma | 7.10.1 | npm `latest` tag of `prisma` points to 8.0 RC — pinned to 7.10.1 (`prev`) on purpose |
| pg / @types/pg | 8.23.1 | driver for the Prisma adapter and tests |
| zod | 4.6.7 | |
| pino | 10.4.0 | |
| eslint | 10.16.0 | plugins `eslint-plugin-react`/`jsx-a11y` declare peer ≤ 9 but lint runs cleanly; ESLint 9 is EOL |
| prettier | 3.10.2 | |
| dependency-cruiser | 18.9.0 | |
| vitest | 5.1.2 | |
| better-auth | 1.7.30 (MIT) | Sprint 2; schema generated with `auth@1.7.30 generate`; telemetry disabled |
| redis (node-redis) | 6.4.0 (MIT) | Sprint 2; official client; rate-limit counters only (`disableOfflineQueue`, fast fallback) |
| nodemailer / @types/nodemailer | 10.6.4 (MIT-0) / 8.0.2 | Sprint 2; SMTP transport for transactional email (TD-009 provider still pending — any SMTP provider) |
| simple-icons | 16.41.0 (CC0-1.0) | TD-035; WhatsApp mark |
| @types/node | 24.19.4 | |
| Docker images | `postgres:17-alpine`, `redis:8-alpine`, `axllent/mailpit:v1.32`, `node:24-alpine` | |
| GitHub Actions | checkout@v7, setup-node@v7, pnpm/action-setup@v6 | |

## 4. Dependency Admission Checklist

Before adding any dependency: purpose and MVP necessity · alternatives considered · license (MIT/Apache/BSD preferred; no paid/copyleft surprises) ·
maintenance activity and security advisories · compatibility with Next.js 16 / React 19 / Node LTS / ESM · bundle impact (client deps) ·
record the decision here (and an ADR if architectural).
| TD-033 | Worker bundling | ADOPTED (Sprint 3) | esbuild 0.28.2 (MIT, dev dependency) bundles `src/worker/index.ts` with its dependencies into one self-contained `dist/worker.mjs` (~8.5 MB; `pnpm build:worker`, part of `pnpm build` and the Docker build). Dependencies are bundled because Next.js inlines some packages (e.g. `@prisma/adapter-pg`) into its server chunks, so the standalone `node_modules` is incomplete (found by the CI image check). Alternative tsx at runtime rejected (needs full dev dependencies in the image). |
| TD-034 | Mobile app stack (ADR-0017) | APPROVED (owner, 2026-12-10) | React Native + Expo (Expo Router, development builds, EAS Build), HeroUI Native (MIT) + Uniwind (Tailwind v4), `@better-auth/expo` + `expo-secure-store`, `expo-notifications` + `expo-server-sdk-node` (Expo push, free; no personal data in notifications). Pinned in SPR-015-T001: Expo SDK 58.1 (RN 0.88.2), heroui-native 1.1.2 (Apache-2.0), uniwind 1.14.1 (MIT, free package), tailwindcss 4.3.5, better-auth + @better-auth/expo 1.7.30 (server and app), @expo-google-fonts/inter 0.4.3 (MIT + OFL), tailwind-variants 4.0.2, tailwind-merge 3.4.0. `mobile/` is its own pnpm project (node-linker=hoisted), CI job `mobile` (typecheck + `expo export`). Untitled UI icons are MIT but DOM-only (RN versions decided in M1). Pubb `@pubb/sdk` 0.3.0 was verified on Expo Go 58.0.6/Hermes by connecting and subscribing to the public `notifications` channel; realtime is still only a refetch hint. Rejected: Flutter (no shared TypeScript), PWA (no store, limited iOS push), NativewindUI (paid), React Native Paper (Material look), Tamagui (own styling system). |
| TD-035 | Brand marks (WhatsApp) | ADOPTED (owner request 2026-12-21) | simple-icons 16.41.0 (CC0-1.0 data, free, no runtime dependencies) for the WhatsApp mark on the "WhatsApp ile gönder" button. Web imports `siWhatsapp` (tree-shaken); the app gets a generated `mobile/src/lib/brand-icons.ts` (`pnpm mobile:icons`, test keeps it in sync) because Metro would bundle the whole set. The mark is WhatsApp's trademark: shown unchanged in its brand green next to the action it labels. Alternatives: Untitled UI and Heroicons have no brand marks; hand-drawn marks rejected. |

TD-034 follow-up, push (SPR-015-T006, 2026-12-11): server `expo-server-sdk` 8.0.0 (MIT, Expo team, Node >= 22.12) sends through the Expo push service; app `expo-notifications` ~58.1.11 and `expo-device` ~58.0.5 (Expo SDK 58 versions). Delivery needs, outside the code: an EAS project id (`npx eas init`, writes `extra.eas.projectId`), Firebase Cloud Messaging V1 credentials for Android and an APNs key (paid Apple Developer account) for iOS, uploaded to EAS; and our own development or store build (push is not in Expo Go since SDK 53).
