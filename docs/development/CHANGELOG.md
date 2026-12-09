# Changelog

Format based on Keep a Changelog. Versions follow SemVer once the application is released.

## [Unreleased]

### Changed
- 2026-12-08: Wording — time slots are "randevu saati" and bookings "randevu" across the UI (no more "seans"/"rezervasyon").
- 2026-12-08: Follow-ups — several opening ranges per weekday; participant minimum checked against the maximum; requirements on archived pools refused with a clear message; agencies see an explanation instead of 404 on provider pages; platform-admin reads audited; consistent `KIND_REQUIRED` errors; no more theme script warning in development. (SPR-004B-T003)
- 2026-12-08: Platform-managed accounts (ADR-0012) — public sign-up and self-service organization creation removed; Aktiverno admin panel (`/admin`) creates organizations and agencies with their first user, suspends/reactivates them; users choose their password through a one-time set-password link; owners add staff the same way (email invitations removed); `pnpm admin:create` bootstraps a platform admin; organization switcher shown only with several organizations. (SPR-004B-T002)
- 2026-12-08: Model correction (ADR-0012) — tenants are providers (Organizasyon) or agencies (Acente) instead of operator/partner capabilities; partnerships removed; Turkish-only UI with Europe/Istanbul and TRY (English catalogue, language switcher and per-organization locale settings removed; activity texts are plain Turkish). (SPR-004B-T001)

### Added
- 2026-12-09: Top bar — page path, quick search by reference or guest name from any page, a bell with requests waiting (live) and a "Yeni randevu" button; it stays at the top while scrolling.
- 2026-12-09: Navigation moved to a left sidebar (account, theme and sign-out at the bottom); on phones a menu button opens it as a drawer (previously the top menu was hidden on small screens).
- 2026-12-09: Start pages and calendar — providers see today's bookings, people, confirmed total, requests to decide, today's times with occupancy bars, the next bookings and the week; agencies see their coming week and requests waiting for providers; a weekly calendar (Takvim) shows bookings by day; booking lists and the calendar filter by activity, agency/provider, status and reference or guest name. (SPR-010)
- 2026-12-09: Notifications — agency bookings email the other party in Turkish (new request, change request, cancellation to the provider; confirmation, rejection, expiry, cancellation, changes and decisions to the agency), without guest data; booking and availability screens refresh by themselves through Pubb realtime (or every minute without a live connection), and the booking form updates remaining places live. (SPR-009)
- 2026-12-09: Booking lifecycle — staff edit bookings (time, people or vehicles, guest details, manual total) with the price recalculated and nothing changed if the new time does not fit; agencies edit their requests, and changes to confirmed bookings go to the provider as change requests (new places held 24 h, approve/reject/withdraw, automatic expiry); staff mark started bookings as completed or no-show; every booking shows its history; "Onay bekleyen" lists new and change requests from today on. (SPR-008)
- 2026-12-09: Agency booking — agencies browse every active provider and its activities (today's prices, open times), send a booking request (PENDING) that holds the places for 24 h or until the cut-off, and follow their own bookings; providers see pending requests on the start page and confirm or reject them (with a reason); unconfirmed requests lapse automatically (worker); agencies cancel pending requests, and confirmed bookings until the cancellation cut-off. Bookings list filters by status and pages through results. `pnpm db:seed` creates local test accounts (password = email) and sample activities. (SPR-007)
- 2026-12-08: Randevular — the provider's staff book by phone or walk-in: pick a time (with places left) or a rental range, people or vehicles, live price (manual total allowed), guest name and phone; confirmed at once; cancellation releases the places. Overbooking is prevented under concurrent requests. (SPR-006)
- 2026-12-08: Prices — the provider enters a default price per participant type (or per vehicle) and optional season prices in TL. (SPR-005-T003)
- 2026-12-08: Availability — remaining places per session and a rental check ("how many ATVs between 13:00 and 14:00") that respects maintenance, preparation/buffer times, opening hours, steps, cut-off and the 3-month horizon. (SPR-005-T002)
- 2026-12-08: Session plans and sessions — weekdays and start times per plan (several plans, e.g. summer and winter), sessions created 3 months ahead and rolled forward hourly, extra one-off sessions, close/reopen/cancel per session; sessions page per activity. (SPR-005-T001)
- 2026-12-08: Activities — sessions or time-range rentals, booked by people or by vehicles (ADR-0011); participant types, resource requirements, readiness checks before sale, configurable booking/cancellation rules with organization defaults. (SPR-004-T002)
- 2026-12-08: Resources — pools by quantity or individually tracked units, unavailable periods (maintenance/breakdown) in the organization's time zone, capacity never exceeded; booking modes decided (ADR-0011). (SPR-004-T001)
- 2026-12-08: Team management — invite by email with a role, accept/decline, change roles, remove or leave (last owner protected); transactional outbox and background worker (`pnpm worker`) for invitation emails. (SPR-003-T007, T008)
- 2026-12-08: Organizations — create (caller becomes Owner), switch, profile settings; predefined roles and permissions with capability rules; tenant isolation tests; audit log; same-origin check for API writes. (SPR-003-T001…T006)
- 2026-12-08: Web UI — Untitled UI app shell, Turkish/English (next-intl, language cookie), light/dark mode, sign-in, sign-up, email verification, forgot/reset password screens. (SPR-002-T005, T006)
- 2026-12-08: Auth rate limiting per client IP and per (hashed) email with Redis and an in-process fallback. (SPR-002-T004)
- 2026-12-08: Authentication with Better Auth — email/password sign-up and sign-in, email verification, password reset (tr/en emails over SMTP), `GET /api/v1/me`; organization plugin validated by spike. (SPR-002-T001…T003, T007, T008)
- 2026-12-08: Engineering foundation — Next.js 16 app skeleton, shared kernel, Prisma 7 with baseline migration, health and OpenAPI endpoints, Vitest unit/integration tests, Docker Compose, Dockerfile and GitHub Actions CI. (SPR-001-T001…T010)
- Phase 0 documentation: agent instructions (AGENTS.md, CLAUDE.md), product and functional requirements, business rules,
  architecture, database design, API contract, security, UI guidelines, testing strategy, deployment, ADR-0001…0009,
  roadmap, tasks, project state, handoff and technology decisions. (SPR-000)
- 2026-12-08: Inkspect AI pull request review installed locally and connected to the repository; setup documented in DEPLOYMENT.md §8. (SPR-001-T011)
- 2026-12-07: Realtime provider confirmed as Pubb (ADR-0010); Inkspect adopted for AI pull request review (TD-031, SPR-001-T011). (SPR-000)
