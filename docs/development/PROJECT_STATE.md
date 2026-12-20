# Project State

_Last updated: 2026-12-13 (SPR-015-T009 mobile redesign phase 1) by Claude Code_

| Item | Value |
|---|---|
| Current phase | Sprint 15 — Mobile app |
| Current sprint | S15 |
| Current task | SPR-015-T009 (mobile redesign + web parity, phase 1); T006 push delivery still pending the owner's EAS/FCM/APNs setup |
| Branch | `chore/s13-security-review` |

## Mobile redesign (SPR-015-T009…T012)
Owner request 2026-12-13: light theme only, a more modern look, new bookings easier to reach, and everything a provider or agency can see and do on the web also in the app. Phase 1 (T009) adds the screen kit, the new tabs (Home, Bookings, centre "+", Approvals/Providers, Menu), the start page, day-by-day bookings with filters and search, and redesigned detail, approval and booking screens. Phase 2 (T010, PR #63) adds booking edit/cancel/withdraw/history; phases 3–4 (T011/T012) add activities, resources, reports, organization, team and booking-rule settings from the Menu tab. Web-only for now: CSV exports, weekly calendar, support-access list.

## Mobile sign-in design
The owner-requested sign-in refresh (SPR-015-T008) runs on the Android emulator with local Cappadocia artwork above a centered native script wordmark and a scrollable email/password form.

## Implemented features
Identity: Better Auth email/password, verification, reset, `/api/v1/me`, auth rate limits (Redis optional). Web UI: Untitled UI shell, Turkish only (next-intl catalogue), light/dark, auth screens. Organizations: provider/agency kinds (ADR-0012), created by the platform admin panel (`/admin`, set-password links, suspend), switch/settings, code-defined roles and permissions, tenant isolation tests, audit log. Team members added by owners with set-password links, transactional outbox + background worker. Resource pools, units, unavailability. Activities (sessions/rentals, booked by people or vehicles), participant types, resource requirements, booking rules. Session plans and sessions (90-day horizon, worker roll-forward), availability per session and rental range, base prices with seasons. Bookings by provider staff with allocation under locks (no overbooking), price snapshot, idempotency, cancellation. Agency booking: browse every active provider, PENDING requests holding capacity 24 h, provider confirm/reject, automatic expiry, agency cancel until the cut-off, paginated booking lists. Dev seed (`pnpm db:seed`). Booking lifecycle: staff and agency modifications (agency changes of confirmed bookings as change requests), completed/no-show, booking history. Booking emails to the other party and realtime screen refresh (Pubb, polling fallback). Start pages for providers and agencies, weekly booking calendar, list filters. Left sidebar + top bar, wide-screen layouts. Platform administration: users (block, sign out everywhere), audit viewer, support access (ADR-0013). Reports: revenue by activity day with breakdowns, occupancy (slots, resources), CSV export, admin overview. Pricing (ADR-0014): providers price each booking; agencies book without a price; price definitions per agency × activity prefill the confirmation (ADR-0018). Bookings: customer name + validated phone, transfer with pick-up place, description, ATV riders 2N/2N − 1. One activity model (ADR-0015): vehicles × fixed duration at the day's free start times, plain booking numbers, clickable list rows. Mobile M0: Expo SDK 58, HeroUI Native + Uniwind web-token theme, Better Auth Expo sign-in, today's bookings and web-only routing. Sign-in/out was verified on iPhone Expo Go; the five app flows were verified separately on Android API 35. A temporary Expo Go/Hermes probe provided public-channel compatibility evidence for Pubb SDK 0.3.0; the shipped spike does not yet contain realtime subscription code. Engineering foundation: Next.js 16 app skeleton, shared kernel, Prisma 7 + baseline migration, health endpoints, OpenAPI document, tests, Dockerfile, CI. Tooling: Inkspect AI PR review (SPR-001-T011).

## Incomplete / next
- SPR-015-T002 is in progress. The broader physical-device matrix and push checks remain with their corresponding screen/push/store milestones. Production launch (S14) remains on hold by the owner. Remaining Sprint 13 hardening items (security review, E2E, KVKK, backup drill, rate limits, performance) are not yet scheduled. Subscriptions/plans (FR-ADM-02) are deferred. Inkspect credits remain exhausted.
- Owner approval of ADR-0001…0010 (still `Proposed`); answers to business questions Q-01…Q-18 (`docs/BUSINESS_RULES.md` §9).

## Current architecture (proposed)
API-first modular monolith on Next.js 16 + TypeScript; Better Auth; PostgreSQL + Prisma 7; Redis (rate limiting); worker process with
PostgreSQL outbox; Pubb for realtime refetch notifications; Inkspect for AI PR review (tooling); Docker Compose on a Linux VPS. Modules: identity, organizations, catalog, pricing, reservations,
notifications, reporting, subscriptions, audit, platform-admin. See `docs/ARCHITECTURE.md`.

## Known bugs
None (no code).

## Technical debt
- None open (the retired session/participant code is removed by SPR-013-T005).

## Blockers
None. (TD-001 resolved: realtime provider is **Pubb**, pubb.io — ADR-0010. Inkspect approved for AI PR review — TD-031.)

## Pending decisions
Business: Q-01…Q-18. Technical: TD-004 (package manager), TD-009 (email), TD-012 (i18n lib approval),
TD-014 (hosting/KVKK), TD-020 (proxy), TD-030 (Redis vs Valkey), TD-031 (Inkspect: local Docker decided; tunnel, GitHub App, models/budget open), TD-032 (Pubb full plan; apps per env, data location/DPA open).
All ADRs (0001–0010) are `Proposed`.

## Last verified build status
2026-12-10: M2 local production build and mobile exports passed; M1 local production build and Android/iOS exports passed. Previous M0 PR #52 CI `verify`, `docker` and `mobile` ✓; local `pnpm build` ✓; mobile `pnpm export` ✓ for iOS and Android.

## Last verified test status
2026-12-10: M3 Android creation verified for both organization kinds, 168 unit and 111 integration tests passed. M2 Android Expo Go 5/5 on two runs including completion/no-show, 162 unit and 111 integration tests passed. M1 Android Expo Go Maestro 5/5 ✓; mobile typecheck and generated response check ✓; root `pnpm check` ✓ (35 files / 160 tests); PostgreSQL integration 18 files / 111 tests ✓.

## Next recommended action
M3 verified on Android and in PostgreSQL. Verify the M4 decision queue and complete PR review.
