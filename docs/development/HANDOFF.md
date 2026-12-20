# Agent Handoff

## Last Agent
Claude Code (Opus 5.5), 2026-12-11, continuing SPR-015-T005 after OpenAI Codex ran out of usage (before that: OpenAI
Codex — SPR-015-T005 mobile provider decisions). The owner confirmed Turkish for the current release and catalogue-based support for future languages.

## Current Branch
`feat/mobile-redesign-shell` from `main` `8693ecc` (PRs #59–#61 merged by Codex). No review-bot commits in the last ten.

## Mobile redesign phase 1 (2026-12-13, Claude Code) — SPR-015-T009 IN_PROGRESS
Owner request: light theme only; web parity for providers and agencies; new booking easier to reach; modern lists and
detail screens; settings in the app. Split into T009 (this PR: shell, kit, home, bookings, detail, approvals, wizard,
providers list, menu), T010 (booking edit/cancel/history/change requests), T011 (activities, resources, reports),
T012 (settings: organization, team, booking settings).
- Light only: `mobile/app.json` `userInterfaceStyle: light`, `Uniwind.setTheme('light')`, `StatusBar style="dark"`.
- Kit: `components/ui.tsx`, `booking-card.tsx`, `date-strip.tsx`, `icon.tsx` (Heroicons generated from the npm package);
  `tab-icon.tsx`, `upcoming-tab.tsx` and the `requests` placeholder tab removed.
- Tabs: `home`, `bookings`, `new-booking` (raised centre "+", testID `tab-newBooking`), `approvals` | `providers`, `menu`.
  `workspaceTabs` returns `{ newBooking, approvals, providers }`; agencies need `booking:create` + `availability:read`.
- Server: OpenAPI response schemas for `GET /dashboard` and `GET /providers` (no behavior change); `pnpm mobile:api`
  now also generates their types.
- Maestro: sign-out goes through `tab-menu`; flows wait for `home-title`; agency flow checks `providers-title` and
  `tab-newBooking`. Not run here (the owner tests in Codex).
- Verified: `pnpm --dir mobile exec tsc --noEmit` ✓, `expo export` iOS + Android ✓, root `pnpm check` ✓ (38 files,
  172 tests), `pnpm mobile:api --check` ✓.
- Merged as PR #62 (`979fe5f`). Codex P2s (pending request vs. provider shortcut; day link leaves search) fixed
  before merge; Inkspect P2 (day picker range) answered and fixed in T010.

## Mobile parity phase 2 (2026-12-13, Claude Code) — SPR-015-T010 IN_PROGRESS
- Branch `feat/mobile-booking-actions`. `lib/booking-actions.ts` mirrors the web detail rules (edit before the start;
  cancel until the end — agencies always, providers confirmed only; withdraw change; provider decisions go to Approvals).
- `app/(app)/booking-edit/[id].tsx`: day strip + start times (`&bookingId=` so its own vehicles count as free), vehicles,
  people, guest fields, provider total on confirmed bookings (a typed total replaces the rate). PATCH sends only the
  changed slot fields with `expectedVersion`; 412/`SLOT_CHANGED` reloads.
- Detail: actions section, inline cancel reason, history timeline (`GET /bookings/{id}/history`).
- `DateStrip browse`: week arrows, month labels, scrolls to the selected day.
- Verified: mobile `tsc` ✓, `expo export` iOS+Android ✓, `pnpm check` ✓ (39 files, 175 tests).
- Merged as PR #63 (`361fdfb`); Codex P2 (another day without a time) fixed before merge.

## Mobile parity phases 3–4 (2026-12-13, Claude Code) — SPR-015-T011/T012 IN_PROGRESS
- Branch `feat/mobile-operations`. Screens under `mobile/src/app/(app)/manage/`, reached from the Menu tab
  (Yönetim: activities, resources, reports; Ayarlar: organization, team, booking rules, web panel). Guards in
  `(app)/_layout.tsx`: provider operations need an active provider membership; reports `report:read` or
  `report:read-own`; organization and team any active member. Write buttons follow the same permissions as the web.
- Response types in `lib/manage.ts` mirror the server views (no OpenAPI schemas for them yet); pure helpers in
  `lib/manage-format.ts` (opening-hours check, Turkish date-time ↔ wall time, report presets) are unit-tested.
- Team: the set-password link is shown once and shared with the OS share sheet; it is never logged.
- Verified: mobile `tsc` ✓, `expo export` iOS + Android ✓, `pnpm check` ✓ (40 files, 178 tests).
- Not covered on mobile (web only): CSV exports, the weekly calendar view, support-access list.
- Next: owner device check in Codex; follow-ups from that.

## Sign-in illustration clearance (SPR-015-T008)
PR #60 merged at `71fd596`. No bot commits in the ten inspected at startup. The illustration and signature occupy separate rows so the wordmark cannot cover the ATV. `pnpm --dir mobile typecheck` and Android Maestro `01-smoke-sign-in-screen.yaml` passed. Verified both wheels, rider and balloon in `mobile/e2e-results/signature-spacing/login.png`. Next: merge after CI and review.

## Centered sign-in signature (SPR-015-T008 follow-up)
Branch `feat/mobile-signature` from PR #59. No bot-authored commits in the ten inspected at startup. The wordmark overlaps the illustration and uses the platform script face. Headings are centered and input labels keep their leading alignment. Android Maestro flows 01 and 02 passed (2/2), and the screenshot was visually inspected. `pnpm --dir mobile typecheck` passed. The first local export process terminated unexpectedly. `pnpm --dir mobile exec expo export --platform ios --platform android --max-workers 1 --output-dir dist` passed. Local evidence: `mobile/e2e-results/signature/`. Physical iOS rendering was not checked. Next: merge when CI and review pass.

## Mobile sign-in refresh (2026-12-12, SPR-015-T008)
Branch `feat/mobile-sign-in-design` started at `c96277a`; no review-bot commits in the last ten at startup. The bundled illustration and native form use the existing Turkish catalogue, theme and account provisioning. No server changes, new packages or migrations. Verified with `pnpm --dir mobile typecheck`, `pnpm --dir mobile export` (iOS and Android), and `maestro test` on Android API 35. Flow 01 passed. Flow 02 initially exposed the keyboard covering the password field; the illustration now collapses during keyboard entry, and the targeted flow 02 rerun passed. Local reports and screenshots: `mobile/e2e-results/signin-redesign/`. Next: review and merge PR #59 when required checks pass.

## Owner requests of 2026-12-20 (Claude Code) — SPR-013-T012
- PR #72 (`76b175d`): organization kind hidden in settings; tax number removed everywhere (migration `…_remove_tax_number`).
- PR #73 (`05876a9`): "Müşteri" (name + validated phone, `src/shared/phone.ts`), transfer switch + pick-up place, booking
  description (the `notes` field), ATV riders 2N or 2N − 1 (BR-BKG-15; held with an agency change request). Migration
  `…_booking_transfer`. Codex P1 (activity lookup without organization filter) and P2 (people count of an ATV change
  request applied too early) fixed before merge.
- Branch `feat/agency-prices`: price definitions (ADR-0018, FR-PRC-05, BR-PRC-06): `agency_price` (migration
  `20261220110353_agency_prices`), `GET /agencies`, `GET/PUT /agency-prices`, `DELETE /agency-prices/{id}` (`pricing:manage`
  to edit), `suggestedUnitPriceMinor` on provider booking views; web tab `/settings/prices`, confirm panel prefill; mobile
  Menu → Fiyat Tanım and approvals prefill (vehicles × price). Demo seed adds two definitions.
- Verified on this branch: `pnpm check` ✓, `pnpm test:integration` ✓ (23 files, 127 tests), mobile `tsc` ✓, Android
  `expo export` ✓, `pnpm build` ✓, demo seed on a fresh DB (182 bookings, 2 definitions), Chromium screenshots of
  `/settings/prices` and the confirm panel (prefilled 1.400 / 2.800, no page errors).
- Owner after merge: `pnpm install`, `pnpm db:migrate`, `pnpm db:generate`, restart `pnpm dev` and `pnpm worker`.

## Transfer details over WhatsApp (2026-12-20, Claude Code)
Owner chose wa.me after weighing the WhatsApp Cloud API (per-message charges, Meta Tech Provider onboarding) and
unofficial libraries (whatsapp-web.js, WaSP/Baileys: ban risk, declined). `src/shared/transfer-message.ts` (copied to
`mobile/src/lib/transfer-message.ts`, test keeps them identical) builds the text; the web and mobile booking detail show
"WhatsApp ile gönder" on pending/confirmed transfer bookings, opening `https://wa.me/?text=…` (no recipient: the sender
picks the driver). PRs #75 (compact booking form) and #76 (agency request hint removed) merged earlier the same day.

## Removed booking fields (2026-12-17, Claude Code)
Owner: remove "Otel / alış yeri" and "Acente referans no" everywhere. Done on web, mobile, API, OpenAPI, demo seed, tests and
docs; migration `20261217161031_remove_pickup_and_agency_reference` drops `booking.pickup_info` and
`booking.agency_reference` (values lost; nothing is in production). The owner runs `pnpm db:migrate`.

## Security review (2026-12-16, Claude Code) — SPR-013-T006 IN_PROGRESS
Owner approved Sprint 13 for the whole system (web, API, worker, mobile, infrastructure); tasks SPR-013-T006…T011 added.
Branch `chore/s13-security-review`. Report `docs/security/SECURITY_REVIEW_2026-12.md`: F-01…F-08 fixed in this branch,
F-09 (API rate limits) → T007, R-01 breached passwords, R-02 absolute session lifetime, R-03 nonce CSP, R-04 admin 2FA
await the owner's decisions. New tests: `tenant-isolation.int.test.ts`, `request-limits.int.test.ts`,
`security-headers.test.ts`, `json-body.test.ts`, logger serializer test. Production build checked in Chromium with the CSP
(0 violations on nine pages).

## Demo data (2026-12-13)
`pnpm db:seed:demo` (`src/cli/seed-demo.ts`, bundled by `scripts/build-worker.mjs`) adds samples to the seeded
organizations through the use cases: extra activities (active, draft with readiness issues, archived), a unit-tracked
buggy pool (one unit retired), three unavailability windows, and ~180 bookings: 30 days back (completed, no-show,
unclosed, cancelled; made 45 days ahead and moved back), today, and 14 days ahead with every agency request and change
state (pending, confirmed, rejected, cancelled, expired; change pending/approved/rejected). Runs once (guard: activity
"ATV Gece Turu"). Verified on a scratch database: `pnpm db:seed` then `db:seed:demo` → 183 bookings, 1 expected skip
(Buggy closed on Sundays); second run stops at the guard.

## Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed. Updating the owner's clone needs delete permission on the connected folder (git replaces files); request it
  before `git merge` (2026-12-10: a merge without it stopped half-way and had to be finished the next morning).
- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time. The agent cannot reach the owner's local PostgreSQL.

## Current Task
SPR-015-T009 (mobile redesign phase 1), then T010–T012. Previous: SPR-015-T005: provider decision queue for pending agency bookings and requested changes. Approval and rejection follow effective permissions. All four decision endpoints accept an optional expectedVersion and verify it after locking the tenant-scoped booking. Mobile submits the reviewed version; existing callers can omit it. No new packages or database migration. Device verification uses a separately migrated and seeded local database.

## M5 checkpoint (2026-12-11, Claude Code) — SPR-015-T006 IN_PROGRESS
- Server: `push_device` (identity; migration `20261210223551_push_devices`, cascades with user and session),
  `POST/DELETE /api/v1/me/devices`, `AuthenticatedContext.sessionId`, `src/infrastructure/push/push.ts`
  (`expo-server-sdk` 8.0.0; test seam `setPushSenderForTests`), booking-notification handler pushes after the emails
  (best effort, `DeviceNotRegistered` tokens deleted), `bookingPush` = email subject (number only). Optional
  `EXPO_ACCESS_TOKEN`.
- App: `expo-notifications` (loaded only outside Expo Go) + `expo-device`; `src/lib/push.ts` registers once per session
  after `/me`, `DELETE` before sign-out, notification tap → `/booking/[id]`; app.json plugin with channel `bookings`.
- Checks: `pnpm check` ✓ (172 unit), `pnpm test:integration` ✓ (19 files, 116; `push.int.test.ts` 4), `pnpm build` ✓,
  `pnpm mobile:api --check` ✓, mobile `tsc` ✓ and `expo export` iOS+Android ✓.
- Not verified: delivery to a phone. Needs the owner: `npx eas init` in `mobile/`, FCM V1 credentials (Android) and an
  APNs key (iOS, paid Apple Developer account) in EAS, then a development build. Owner after pulling: `pnpm install`
  (root: expo-server-sdk), `pnpm db:migrate` + `pnpm db:generate`, `pnpm --dir mobile install`.
- Still open from M4: the Android run of the approval decisions (fixture requests needed).

## M4 checkpoint (2026-12-11, Claude Code)
Codex left PR #57 (`7e75791`) open with an uncommitted change in the owner's clone: the decision queue
(`needsDecision=true`) now excludes requests whose hold expired (`pendingDecisionFilter`, shared with the start-page
count) plus a regression assertion. That change is committed here. Inkspect round 1 on #57 (1 × P0, 3 × P2) fixed:
- P0: no credentials in Maestro flows; `<ROLE>_EMAIL/_PASSWORD` come from `AKTIVERNO_E2E_*` or the local development
  seed (`pnpm db:seed` refuses production). The seed accounts are local test fixtures, not a provisioned secret.
- Blank-price change approval shows the total it keeps (`blankApprovalTotal`, mirrors the server's `priceAfter`:
  rate × requested vehicles/people, per-person → vehicles keeps the agreed total).
- Decision writes reconcile with a read only while the Approvals screen is focused (`refreshIfFocused`).
- Booking rejection and change approval are also tested with the current version.
Checks here: `pnpm check` ✓ (171 unit), `pnpm test:integration` ✓ (18 files, 112), `pnpm --dir mobile typecheck` ✓.
Not done: the Android run of `mobile/.maestro/approvals/provider-decisions.yaml` (needs four fixture requests, see the
flow's env: CONFIRM_BOOKING, REJECT_BOOKING, APPROVE_CHANGE, REJECT_CHANGE).

## M3 checkpoint
SPR-015-T004 builds on the existing tenant-scoped availability and create APIs. Provider staff enter a total in TRY; agencies browse providers and request a booking without a price. A retry after an uncertain response uses the same idempotency key and body. No dependencies or migrations added. The local default database is missing the earlier 20261210120000 migration. Android fixture verification uses a separately migrated and seeded local database; the original database was left intact. Local `pnpm --dir mobile typecheck`, `pnpm --dir mobile export` (Android/iOS), `pnpm build`, `pnpm check` (166 tests), and `pnpm test:integration` (111 tests) passed. First Android run exposed a byte-array Metro health response on Windows. A subsequent run reached the agency form but Maestro’s keyboard dismissal navigated away. The test now uses the keyboard enter action. PR review follow-up rejects ambiguous leading-zero prices and defers the current capacity decision to the server; `pnpm exec vitest run tests/spikes/mobile-booking-form.test.ts` passed 5/5. Further regressions cover ambiguous decimal input and a misplaced plus in phone numbers; the final focused suite passed 6/6 and `pnpm check` passed 168/168. All five Android scenarios passed across two runs. With the emulator forwarding to the separate fixture API, `mobile/scripts/android-e2e.ps1 -Mode expo-go -ApiPort 3031 -MetroPort 8081 -CreateBookings` passed smoke, wrong password, agency and admin (4/5; first provider tab tap did not navigate). The targeted `maestro test -e CREATE_BOOKINGS=1 ... mobile/.maestro/04-provider-sign-in-out.yaml` passed 1/1 after enabling a conditional tap retry. Evidence: `mobile/e2e-results/20261210-213235/`, `mobile/e2e-results/m3-provider-verification/report.xml`, and `mobile/e2e-results/m3-merge-check.log`. A PostgreSQL read on the two synthetic mobile bookings verified PENDING with no price and CONFIRMED with total_minor 125000. Separate API verification: create 201, same key and payload 200 with the original ID, insufficient capacity 409. The emulator port forwarding was restored.

## M2 checkpoint
SPR-015-T003 adds booking details, provider completion/no-show through the existing authorized APIs, paginated reads of today’s bookings and focus/foreground/pull refresh. PR #54’s P3 terminology finding is addressed. No dependency or DB migration. Local `pnpm --dir mobile typecheck`, `pnpm --dir mobile export` (iOS + Android), `pnpm build`, `pnpm check` (36 files, 161 tests), and `pnpm test:integration` (18 files, 111 tests) passed. The first format check reported YAML line endings; formatting and rerunning the root check passed. `mobile/scripts/android-e2e.ps1 -Mode expo-go -CompleteBookingNumber 1008 -NoShowBookingNumber 1009` passed 5/5 on Android API 35. Verified both final statuses in local PostgreSQL. The agency viewed its booking without outcome controls. Local evidence: `mobile/e2e-results/20261210-203250/` and `mobile/e2e-results/m2-*.log`.
PR #55 review follow-up preserves loaded data on transient failure, cancels superseded reads, uses the write response or reconciles against a read, uses server time when available, and applies outline buttons. The repeat Android run with fresh synthetic bookings 1010/1011 passed all five flows (`mobile/e2e-results/20261210-204038/summary.md`); local PostgreSQL confirmed COMPLETED and NO_SHOW. A subsequent start-boundary timer correction passed `pnpm exec vitest run tests/spikes/mobile-booking-outcome.test.ts` (2/2), mobile typecheck, and `pnpm check` (162/162; `mobile/e2e-results/m2-merge-check.log`).

## M1 checkpoint
SPR-015-T002 implements permission-based tabs, native icons, Turkish catalogue selection and generated response types. Local checks: `pnpm mobile:api --check`, `pnpm --dir mobile typecheck`, `pnpm --dir mobile export`, `pnpm check` and `pnpm exec vitest run tests/spikes/mobile-navigation.test.ts` (3/3) passed. Final `pnpm check` passed 160/160; `pnpm test:integration` passed 111/111; `pnpm build` passed. `mobile/scripts/android-e2e.ps1 -Mode expo-go` passed all five Maestro flows including permission-based navigation, session persistence, sign-out and admin routing on Android API 35. Evidence: `mobile/e2e-results/20261210-201135/` (summary.md, maestro.log, check.log, test-integration.log, build.log). No database migration. The first CI verify run found that Vitest tried to resolve Expo in the root-only install. The unit project now uses the root tsconfig explicitly; local `pnpm check` passed again (160/160).

## Previous Task
SPR-015-T001 (M0 spike, ADR-0017) is complete and merged as PR #52 (`408fcff`):
- `mobile/`: Expo SDK 58 app (own pnpm project), HeroUI Native + Uniwind with the web tokens (`src/global.css`), Inter,
  Better Auth Expo client (session cookie in SecureStore), `/me` routing (provider/agency → today's bookings; platform
  admin → "web panel" screen; no membership → message), today's bookings list (pull, focus and foreground refresh).
- Server: `@better-auth/expo` plugin, trusted origins `aktiverno://` (+ `exp://` outside production), `/api/v1` writes
  accept `expo-origin` when no `Origin` is present (SECURITY.md §1).
- Root tooling ignores `mobile/` (tsconfig, ESLint, Docker); Prettier formats it. CI job `mobile`: typecheck + export.
- Verified on 2026-12-10: `pnpm check` ✓ (34 files / 157 unit tests, including `mobile-theme.test.ts`),
  `pnpm test:integration` ✓ (18 files / 111 tests), and `pnpm build` ✓. In `mobile/`, `pnpm typecheck` ✓ and
  `pnpm export` ✓ for iOS and Android. The first root check/integration attempt exposed a stale generated Prisma client;
  `pnpm db:generate` refreshed Prisma Client 7.10.1, after which both passed. `.prettierignore` now excludes only the
  git-ignored `mobile/e2e-results/` and Expo-generated `mobile/expo-env.d.ts`.

- Fix after the owner's first device run (2026-12-10): signing out on the bookings screen left the screen in place and the
  next request showed "Bir şeyler ters gitti". Signed-in screens now sit in `src/app/(app)` whose layout returns to
  sign-in when the session ends; a 401 refreshes the session; problems map `reason` then `code`; development builds log
  `[api]`/`[auth]` status codes to the Metro terminal. Server sign-out with `expo-origin` checked: 200.

- Android E2E: `powershell -ExecutionPolicy Bypass -File mobile\scripts\android-e2e.ps1` on AVD
  `ArabamPlus_E2E_API35` passed all five Expo Go 58.0.6/Maestro flows in 4m10s (5/5, 0 failures): smoke, wrong
  password, agency session persistence/sign-out, provider bookings/sign-out and platform-admin web-only. Evidence:
  `mobile/e2e-results/20261210-190417/summary.md` and `maestro-report.xml` (local, git-ignored). The runner now installs
  Expo Go through a reused Metro server, discovers `%USERPROFILE%\.maestro\bin\maestro.bat`, avoids toggling Expo Go's
  development menu when reopening, taps the unobstructed portion of sign-out, and exits non-zero on failure. PowerShell
  parser ✓. The app has no create/update/delete screens yet, so there are no CRUD flows.
- Visual emulator comparison confirmed the UI_GUIDELINES §5 purple primary button, semantic borders, warning status
  chip and Inter font. The mobile theme contract passed 2/2 tests.
- Pubb React Native proof: a temporary `@pubb/sdk` 0.3.0 probe on Expo Go/Hermes connected and subscribed to the public
  `notifications` channel (`state=connecting` → `connected`; `subscribed socket=yes`). Evidence:
  `mobile/e2e-results/20261210-191259-pubb-probe/logcat-react.txt` (local, git-ignored). The temporary probe code and
  dependency were removed after verification; realtime remains a refetch hint.

## Next Action
M2 merged as PR #55. M3 device verification complete. Merge PR #56 when CI and review meet the owner’s conditions. M4 is in progress. PR #54 merged after verify, docker and mobile passed. PR #52 CI `verify`, `docker` and `mobile` all
passed. Inkspect's one P3 documentation-clarity finding was fixed in `43d8c19`, answered and resolved; no P1 or
security finding remained. Inkspect's final review was complete even though its external check reported the known
`action_required`/"review incomplete" status.

## Last Completed Task
SPR-013-T005 (ADR-0016) merged as PR #41 (`7d623f8`): review rounds 2–4 fixed (legacy headcount held until approval,
end checked on same-start edits, covering holds credited to change requests, repeated start/count is no change, stale
form responses dropped, unsettled creates retried with the same key). `pnpm check` ✓ (153 unit),
`pnpm test:integration` ✓ (17 files, 108 tests), CI `verify` ✓ `docker` ✓ on `4a0512d`. Owner's clone synced; owner
runs `pnpm db:migrate` + `pnpm db:generate`.

## Summary of Changes
- Migration `20261210120000_retire_session_model`: `activity_pool` (copied from the requirements), activity keeps type/name/
  description/duration/opening hours/status (duration and hours NOT NULL); drops schedules, sessions, participant categories,
  booking lines, requirement modes, booking/change session and seat columns, retired activity columns and enums.
- Catalog: create `{type, name}`, update `{type, name, description, durationMinutes 5–1440, openingHours}`; readiness
  `NAME_MISSING`, `OPENING_HOURS_MISSING`, `POOL_MISSING`; cut-offs/policy from `catalog_settings` in `ActivityView`.
- Reservations: `activity-setup` (`PUT /activities/{id}/pool`), `availability` (slots only), `bookings.plan` (start on the grid
  via `slotAt`, one pool, allocation = booking range), lifecycle (partial `start`/`units` changes; credit = own units in the same
  range), reports (pool occupancy only), dashboard (no sessions panel), worker (no session roll). `domain/schedule.ts` →
  `domain/calendar.ts` (`BOOKING_HORIZON_DAYS`).
- UI: booking form without sessions/categories; editor/pool form on `/pool`; sessions page and manager removed; dashboard and
  occupancy report trimmed; labels "araç".
- Tests: shared `tests/integration/fixtures.ts`; bookings, booking-lifecycle, agency-bookings, availability, activities,
  notifications, reports, dashboard, platform-admin rewritten; sessions and simple-activities tests removed.
- Docs: ADR-0016, API_CONTRACT, DATABASE_DESIGN, FUNCTIONAL_REQUIREMENTS, BUSINESS_RULES, ARCHITECTURE, PRODUCT_REQUIREMENTS,
  TESTING_STRATEGY, CHANGELOG.
- PR #41 review (Inkspect 9 × P2/3 × P3, Codex 1 × P2) fixed in the same PR: count-only changes and approvals keep the
  stored interval (`plan(..., keep)`); optional `end` check → 409 `SLOT_CHANGED`; edit availability shows the saved
  interval and credits a confirmed agency booking only there; legacy per-person bookings (guest-only edits, no billed
  people change → `PARTICIPANTS_BILLED`, conversion keeps the total, per-person label in the form); OpenAPI texts;
  tests with whole-week dates and distinct units/people.
- Inkspect round 2 (1 × P1, 3 × P2, 1 × P3) fixed: an agency's conversion request on a legacy booking keeps the billed
  people count on the request until approval (approval without a price keeps the agreed total); with an unchanged start
  an `end` must equal the saved end (409 `SLOT_CHANGED`), `end` alone → 422 `START_REQUIRED`; edit form and approval
  panel offer the agreed total (not the per-person rate) for a conversion; concurrent shared-pool test with maintenance.
  `pnpm check` ✓ (151 unit); `pnpm test:integration` ✓ (17 files, 106 tests).
- Inkspect round 3 (2 × P2, 3 × P3) fixed: change-request credit = own holds of the planned pool that cover the whole new
  interval (`domain/availability.heldOver`, also used by edit availability); the form drops a quote refused with
  `SLOT_CHANGED` and refetches; mixed agency/staff race test; fixture validates duration before creating; occupancy test
  with people ≠ units. `pnpm check` ✓ (153 unit); `pnpm test:integration` ✓ (17 files, 107 tests).
- Inkspect round 4 (5 × P2, 1 × P3) fixed: the saved start/count sent again is no change (no change request); a legacy
  typed total needs a price on approval again; the form ignores stale slot and quote responses (sequence refs, also
  after `SLOT_CHANGED`) and retries an unsettled create with the same request and key even without a fresh quote;
  per-person total hint. `pnpm check` ✓ (153 unit); `pnpm test:integration` ✓ (17 files, 108 tests).
- Commands: `pnpm check` ✓ (33 files, 151 unit); `pnpm test:integration` ✓ (17 files, 104 tests); `pnpm build` ✓;
  `prisma migrate diff` (DB vs schema) empty after applying the migration to the sandbox dev DB (activities kept their pools).
  Playwright (system Chrome) as atv@ and acente@: start page, activity editor, booking detail, new booking + edit (own
  vehicles counted as free), occupancy report, agency provider page — no page errors.

## Next Action
1. PR, CI, review; merge per the rule; sync the owner's clone (ask for delete permission first). New migration → owner runs
   `pnpm db:migrate` + `pnpm db:generate` and restarts `pnpm dev`.
2. Define the remaining Sprint 13 (hardening) tasks with the owner.

---

## History (previous handoffs)

### 2026-12-10 — Simplification (ADR-0015)
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-10, simplification (ADR-0015)

#### Current Branch
`feat/simple-activities` (based on `main` `569456a`, after PR #39).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.
- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time.

#### Last Completed Task
Pricing change ADR-0014 (PR #38, PRC-T001…T004 DONE); dev origins fix (PR #39).

#### Current Task
SIM-T001…T004 → IN_REVIEW (TASKS.md "Simplification").

#### Summary of Changes (ADR-0015, owner decisions 2026-12-10: all activities; start times = opening hours stepped by the duration; one platform-wide number sequence)
- Migration `20261210090000_simple_activities`: `booking.number` (sequence from 1001, existing bookings numbered by
  creation time) replaces `booking.reference`; every activity converted to RENTAL × RESOURCE with
  `rental_min = rental_max = rental_step = duration` and hidden fields cleared; one `PER_UNIT` × 1 pool per activity
  (active ones without a pool → draft); participant categories, schedules and unused sessions deleted.
- Catalog: `POST /activities` needs only type + name (`bookingMode`/`bookingUnit` optional, default RENTAL/RESOURCE);
  new rentals get 60 min and daily 09:00–18:00; a rental's `durationMinutes` also sets min/max/step (≤ 1440).
- Reservations: `daySlots` (domain, unit-tested); `GET /activities/{id}/availability/slots?date=` and the agency
  variant (cut-off times left out); search by exact number (`searchConditions`, `bookingNumberOf`), always scoped.
- UI: create form (type, name); editor (general, duration + opening hours, one pool dropdown, status); booking form
  start-time picker with free vehicles ("2 araç boş — yetersiz" disabled when fewer than requested); numbers in lists,
  detail ("Randevu no 1042"), top bar, CSV, emails ("No 1042"); `LinkRow` makes whole rows open the detail (bookings,
  admin organizations/users/support, member lists); "Araç başı fiyat".
- PR #40 Codex P2s fixed in the same PR: the migration closes open per-person change requests as expired and releases
  what they hold (they could not be approved after the conversion); the slot list takes `bookingId` when editing so the
  booking's own vehicles count as free (scoped: 404 for others' bookings); invalid calendar dates → 422. Tests added.
- Not done on purpose: session/participant code and API remain (unreachable from the UI) → SPR-013-T005.
- Commands: `pnpm check` ✓ (162 unit); `pnpm test:integration` ✓ (116, 19 files; new `simple-activities.int.test.ts`);
  `prisma migrate diff` (DB vs schema) empty; migration applied to the sandbox dev DB (7 bookings → 1001…1007);
  Playwright (system Chrome) as atv@ (1440) and acente@ (390): editor, new booking 3 ATV/5 kişi at 14:00 → "Randevu no
  1009", 13:00 shows "2 araç boş — yetersiz" after 6 of 8 booked, list row click opens the detail; only console
  message was a hydration warning caused by Playwright's caret-hiding screenshot style.

#### Next Action
1. This PR: CI green, no P1/security finding → merge; sync the owner's clone. New migration → owner runs
   `pnpm db:migrate` + `pnpm db:generate`, restarts `pnpm dev`.
2. Sprint 13 (hardening), starting with SPR-013-T005.

### 2026-12-09 — Pricing change (ADR-0014) / dev origins
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, pricing change (ADR-0014)

#### Current Branch
`feature/provider-pricing` (based on `main` `6f6a1fa`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.
- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time.

#### Last Completed Task
Sprint 12 reporting (PR #34, #35); dev port 3030 (#36); tunnel origin (#37).

#### Current Task
Pricing change PRC-T001…T004 → IN_REVIEW (TASKS.md "Pricing change").

#### Summary of Changes (ADR-0014, owner decisions 2026-12-09)
- Migration `20261209170000_provider_pricing`: drops `activity_price`, `booking.list_total_minor`,
  `booking_line.unit_price_minor`, `booking_change.list_total_minor`; `booking.total_minor` nullable; adds
  `booking.unit_price_minor`; clears the list price of pending agency requests. **Owner approved removing price lists.**
- Catalog: price lists removed (`prices.ts`, `domain/pricing.ts`, route, `PricesForm`, `prices.int.test.ts`).
- Reservations: `priceFields`/`priceSchema`; `enteredPrice` (domain, unit-tested); direct bookings need a price
  (`PRICE_REQUIRED`); agency schema has none; resource bookings need `participants` (`PARTICIPANTS_REQUIRED`);
  `confirmBooking(ctx, id, price)` requires a price; `modifyBooking` price only by staff, not on pending requests
  (`PRICE_ON_CONFIRM`); `priceAfter` keeps per-unit prices following counts; `approveBookingChange(ctx, id, price?)`.
  Quotes carry no prices. Emails omit the price while unpriced; change copy has no price.
- HTTP: `readOptionalJson` (approve with or without a body); OpenAPI updated.
- UI: new-booking form (people count for resource bookings; provider price per unit + total; agencies see "Fiyatı
  organizasyon onaylarken belirler"); booking detail price section + `PricePanel` on confirm/approve; edit form prefill;
  provider catalogue without prices; list shows "Onayda belirlenecek".
- Seed without price lists.
- PR #38 review P2s fixed in the same PR: a new price sent with new counts uses the planned counts; a typed total is
  stored without a price per unit (stays fixed through changes; edit form prefills it); open change requests with
  legacy unit prices are cleaned by the migration and approval reads only today's line fields; totals computed from a
  price per unit are capped (422 `TOTAL_TOO_LARGE`, max 10.000.000 TL) instead of failing in the database. Tests added.
- The branch was based on a stale local `main` (missing #37): merged `origin/main` in (HANDOFF conflict resolved);
  GitHub had marked the PR as conflicting, so CI had not started.
- Commands: `pnpm check` ✓ (159 unit); `pnpm test:integration` ✓ (113, 18 files); `pnpm db:seed` ✓; Playwright:
  provider ATV booking 2 × 1.500 = 3.000 TL; agency request (3 ATV, 5 kişi) without price; provider confirms at
  1.200/ATV → agency sees 3.600 TL (1440/390 px), no console errors.

#### Dev origins (2026-12-09, owner report: sign-out 403 "Invalid origin: http://localhost:3030")
The owner's `.env` points `BETTER_AUTH_URL` at the Cloudflare tunnel; using localhost then failed. `appOrigins()`
(`src/infrastructure/authentication/origins.ts`, unit-tested) trusts `BETTER_AUTH_URL` plus http://localhost:3030 and
http://127.0.0.1:3030 outside production, for Better Auth `trustedOrigins` and the `/api/v1` CSRF check. Production
unchanged. Owner also saw "Redis unavailable" (Redis container not running; in-process rate limits are the fallback).

#### Next Action
1. This PR: CI green, no P1/security finding → merge; sync the owner's clone. New migration → owner runs
   `pnpm db:migrate` + `pnpm db:generate`, restarts `pnpm dev`.
2. Sprint 13 (hardening).

### 2026-12-09 — Sprint 12 / dev setup
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 12 (reporting)

#### Current Branch
`fix/active-users-metric` (based on `main` `9fe618f`, after PR #34).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.
- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time.

#### Last Completed Task
Sprint 11 without subscriptions (PR #32, follow-up #33). Owner accepted ADR-0013 (2026-12-09).

#### Current Task
SPR-012-T001…T005 → IN_REVIEW.

#### Summary of Changes (SPR-012)
Owner decisions (2026-12-09): revenue on the activity day; confirmed = expected, completed = realized; occupancy by both
time-slot capacity and resources; breakdowns by day/month, activity, party and staff (BUSINESS_RULES BR-RPT-01…04).
- `reservations/application/reports.ts` (behind reservations contracts; ARCHITECTURE notes why not a separate module yet):
  `bookingReport` (one parameterized SQL `GROUP BY`, bigint sums, complete day/month series), `occupancyReport`
  (session seats vs. capacity; pool daily peak by a sweep over allocations, resource-hours), `exportBookings` (≤ 20 000
  rows, audited `report.bookings_exported`), `platformBookingVolume`; organizations `adminPlatformCounts`.
- Permissions: `report:read` all; `report:read-own` own entries; occupancy needs provider + `report:read`.
- CSV (`features/reports/csv.ts`): BOM, `;`, decimal comma, CRLF, formula cells defused; headers from the message catalog
  via `createTranslator` (works in route handlers and tests).
- API: `GET /reports/bookings[?format=csv]`, `GET /reports/bookings/export`, `GET /reports/occupancy` (OpenAPI updated).
- UI: nav "Raporlar" (by permission), `/reports` with tabs, period presets, KPI cards, revenue chart (stacked realized +
  expected, legend, hover titles; table as accessible view), occupancy bars and pool table, CSV buttons. Admin start page:
  4 KPI cards.
- PR #34 review P2s fixed in the same PR: the booking CSV has full start/end date-times (bookings can end on a later
  day); archived pools that were used in the period stay in the occupancy report.
- Docs: ADR-0013 accepted; API_CONTRACT, FUNCTIONAL_REQUIREMENTS (RPT), BUSINESS_RULES (BR-RPT), ARCHITECTURE, CHANGELOG.
- Commands: `pnpm check` ✓ (161 unit; new `csv.test.ts`); `pnpm test:integration` ✓ (117, 19 files; new
  `reports.int.test.ts`); `pnpm build` ✓; Playwright as organizasyon@, acente@, admin@ at 1440/390 px — no console errors,
  no horizontal overflow.

- PR #34 merged. Follow-up `fix/active-users-metric` (review P2): `user.last_sign_in_at` (migration
  `20261209140000_user_last_sign_in`) set by a `session.create` after-hook; active users = recent sign-in or session refresh.

#### Dev port (2026-12-09, owner request)
`pnpm dev` / `pnpm start` listen on **3030** (another app uses 3000 on the owner's machine); `.env.example`
`BETTER_AUTH_URL=http://localhost:3030`. The owner's local `.env` was updated to match. Docker/production still use 3000
inside the container.

#### Dev tunnel (2026-12-09, owner request, PR #37)
`next.config.ts` allows the host of `BETTER_AUTH_URL` (`allowedDevOrigins`, Server Actions `allowedOrigins`, development
only) when it is not localhost, so the dev server works through ngrok/Cloudflare tunnels (README). Owner uses a
Cloudflare quick tunnel to 3030 (ngrok stays on 3000 for Inkspect); the owner's local `.env` `BETTER_AUTH_URL` points at
the tunnel (changes on every `cloudflared` restart).

#### Next Action
1. Follow-up PR: CI green and no P1/security finding → merge; sync the owner's clone. New migration → owner runs
   `pnpm db:migrate` + `pnpm db:generate` and restarts `pnpm dev`.
2. Sprint 13 (hardening).

---

### 2026-12-09 — Sprint 11
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 11 (platform administration, without subscriptions)

#### Current Branch
`feature/platform-admin` (based on `main` `988280c`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.
- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time.

#### Last Completed Task
Sprint 10 (PR #27/#28), sidebar (#29), top bar (#30), wide layout (#31).

#### Current Task
SPR-011-T001…T003 → IN_REVIEW. T004 subscriptions/plans: DEFERRED (owner 2026-12-09: "abonelik hariç diğerleri").

#### Summary of Changes (SPR-011)
- Migration `20261209120000_platform_admin`: `user.disabled_at`, `support_access`, `audit_log(occurred_at)` index.
- Identity: `setUserDisabled` (locks the user row, deletes sessions), `revokeUserSessions`; auth `databaseHooks.session.create`
  refuses blocked users (`ACCOUNT_DISABLED`); `getCurrentSession` treats them as signed out. Sign-in screen message.
- Organizations: `platform-users.ts` (list/search/detail/block/sign-out/link), `platform-audit.ts` (search with names,
  `views` toggle), `support-access.ts` (start/end/list, `authorizeSupport` → read-only `OrganizationContext`,
  `listOwnSupportAccesses` for `audit:read`). Audit: `searchAuditLog`. Reservations: `listBookingsIn`, `bookingHistoryIn`,
  `support.ts` (`supportListBookings`, `supportGetBooking`, each read audited with `supportAccessId`).
- API: `/admin/users…`, `/admin/audit`, `/admin/organizations/{id}/support-access`, `/admin/organizations/{id}/support/bookings…`,
  `/organization/support-accesses` (OpenAPI updated).
- UI: admin nav Organizasyonlar / Kullanıcılar / Kayıtlar; `/admin/users`, `/admin/users/[id]`, `/admin/audit`, support panel
  on the organization page, `/admin/organizations/[id]/support[/bookingId]` (read-only `BookingDetail`); tenant
  Ayarlar → Organizasyon lists support accesses. Breadcrumb duplicate-key fix on admin organization pages.
- ADR-0013 (Proposed): support access without impersonation, account blocking.
- Commands: `pnpm check` ✓ (158 unit); `pnpm test:integration` ✓ (114, 18 files; new `platform-admin.int.test.ts`);
  `pnpm build` ✓; Playwright as admin@ and organizasyon@ at 1440/390 px — users, user detail, audit, organization +
  support panel, support bookings and booking detail, tenant settings: no console errors, no horizontal overflow.

- PR #32 review P2s fixed in the same PR: the caller's open support access is looked up on its own (not only among the
  latest 20); sessions are also deleted on unblock (a sign-in racing the block cannot survive it); audit `from`/`to` must be
  real calendar dates (422 otherwise); the audit page retries only a bad cursor. Tests added for each.

- Follow-up PR (`fix/support-history-paging`): tenant support-access history is paged (`cursor`, settings page "Daha eski
  erişimler") — PR #32 review P2.

#### Next Action
1. This PR: CI green and no P1/security finding → merge; sync the owner's clone. New migration → owner runs
   `pnpm db:migrate` + `pnpm db:generate` and restarts `pnpm dev`.
2. Owner: confirm ADR-0013; later decide subscriptions/plans (SPR-011-T004).

---

### 2026-12-09 — Sprint 10 / design
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 10 (dashboards & calendar)

#### Current Branch
`feature/dashboards` (based on `main` `71d16c2`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.

- After pulling: `pnpm install` when `package.json` changed, `pnpm db:migrate` + `pnpm db:generate` when migrations arrived;
  tell the owner explicitly each time.

#### Last Completed Task
Sprint 9 (PR #24 + #25) and the migration drift fix (PR #26). The owner verified live realtime locally (2026-12-09): channel
auth 200, a new agency request appeared on the provider's screen without reload.

#### Current Task
SPR-010 → IN_REVIEW: start pages, calendar, filters.

#### Summary of Changes (SPR-010)
- `reservations/application/dashboard.ts`: `getDashboard` (kind-specific), `listBookingParties`; `bookings.ts` exports
  `toViews`, `bookingInclude`, `scopeOf`; list filters `partyId` (providers: agency id or `direct`; agencies: provider id) and
  `q` (reference contains, upper-cased / guest name contains, case-insensitive); all OR conditions combined under `AND`.
- API: `GET /api/v1/dashboard`, `GET /api/v1/bookings/parties`.
- UI: `features/dashboard/dashboard-parts.tsx` (KPI, panels, sessions with occupancy meter, booking rows, week strip), start page
  for both kinds, `/calendar` week grid (Mon–Sun, cancelled/no-show hidden unless filtered, up to 1000 bookings per week),
  `BookingFilters` (URL-driven) on Randevular and Takvim, nav item Takvim.
- TD-015 decided: own week grid, no calendar library.
- PR #27 review P2s fixed in the follow-up PR: `activeOnly` list filter so the calendar's 1000-booking limit counts only drawn
  bookings (cancelled/no-show excluded in the query); the search box follows the URL on back/forward.
- Commands: `pnpm check` ✓ (158 unit); `pnpm test:integration` ✓ (110, 17 files; new `dashboard.int.test.ts`); browser run
  as organizasyon@ and acente@: home, calendar, list — no console errors.

#### Design change (2026-12-09, owner request)
Top header replaced by a left sidebar: `src/features/shell/app-shell.tsx` (`AppShell` used by the `(app)` and `(admin)` layouts;
`app-header.tsx` removed). Desktop: fixed `w-72` sidebar; below `lg`: top bar + drawer (React Aria modal, closes on navigation).
The active item uses `bg-primary_hover` (the old `bg-active` class did not exist). Browser run: desktop (provider, admin) and
390 px phone (drawer, navigation closes it), no console errors.

#### Top bar (2026-12-09, owner request)
Choices: quick search, bell, new booking button, breadcrumbs; sticky. `src/features/shell/topbar.tsx` (`Breadcrumbs`,
`QuickSearch` — React Aria ComboBox over `GET /bookings/search`, `AttentionBell` — `GET /bookings/attention`, refreshed by
realtime `booking.changed`, navigation, opening and 60 s polling when not live, `NewBookingButton`); `AppShell` renders it for
every page (admin: breadcrumbs only). `dashboard.int.test.ts` covers search and attention (incl. isolation); browser run at 1440 px
and 390 px, no console errors. The bookings page no longer has its own new-booking button.
PR #30 review P2s fixed in the same PR: icon-only "Yeni randevu" keeps an accessible name; the bell reloads when its channel
becomes live; `/admin/organizations` crumb links to `/admin`; bell items ranked by hold deadline. The bell's "Tümünü gör" link
(`/bookings?status=PENDING`) already includes change requests (`needsDecision`).

#### Wide layout (2026-12-09, owner request)
Empty side areas on wide screens filled: see UI_GUIDELINES "Layout on wide screens". Branch `feature/wide-layout`.
Commands: `pnpm check` ✓ (158 unit); `pnpm test:integration` ✓ (110, 17 files); `pnpm build` ✓; Playwright run over home,
booking detail, new booking, calendar, activity editor, org settings, booking rules at 1920/1366/820/390 px — no console
errors, no horizontal overflow. New messages → the owner restarts `pnpm dev`.

#### Next Action
1. This PR: CI green and no P1/security finding → merge; sync the owner's clone (no new dependency or migration).
2. Sprint 11: platform administration (users, plans, audit viewer, support access).

---


### 2026-12-09 — Sprint 9
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 9 (notifications & realtime)

#### Current Branch
`feature/notifications` (based on `main` `1552ada`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.

#### Last Completed Task
Sprint 8 (PR #22 + follow-up #23): booking lifecycle.

#### Current Task
SPR-009 → IN_REVIEW: booking emails and realtime refresh.

#### Summary of Changes (SPR-009)
- `booking-events.ts`: `audit()` in `bookings.ts` also enqueues `booking.realtime` (every action) and, for agency bookings,
  `booking.notify` (agency actions → provider; provider/system actions → agency) in the same transaction.
- `booking-notifications.ts` (worker handlers, registered in `src/worker/handlers.ts`): Pubb publish of `booking.changed` to the
  provider's and agency's org channels and `availability.changed` (capacity actions) to the provider org + availability channels;
  emails rendered by `booking-emails.ts` (Turkish, escaped, no guest data) to `membersWithPermission(org, 'booking:update')`
  minus the actor.
- `src/infrastructure/realtime/realtime.ts`: publisher port, Pubb HTTP adapter (Bearer secret, Idempotency-Key, status-only
  errors), no-op without config, channel signer (`@pubb/sdk/server`), test hooks. Env: `PUBB_APP_ID`, `PUBB_APP_SECRET`,
  `PUBB_API_HOST`, `NEXT_PUBLIC_PUBB_APP_KEY` (optional; realtime off without the secret).
- `POST /api/realtime/auth` with `mayListenTo` (organizations directory); `SERVICE_UNAVAILABLE` (503) error code.
- Client: `features/realtime/realtime-client.ts` (one connection per tab, live only after `pubb:subscription_succeeded`),
  `RealtimeRefresher` in the app layout (refresh on events / reconnect, 60 s polling while not live), booking form refetches
  times and price on `availability.changed` of its activity (`availabilityChannel` prop).
- Dependency: `@pubb/sdk` 0.3.0 (exact).
- PR #24 review P2s fixed in the follow-up PR: the form refetches on any provider availability change (shared pools), polls
  while its channel is not live and catches up when it becomes live; the page refresher refreshes on every (re)subscription;
  provider price-only changes notify the agency (`booking.price_changed`); notify events carry a snapshot of the booking (and
  change) as of the action, so emails never describe later state.
- Commands: `pnpm check` ✓ (158 unit); `pnpm test:integration` ✓ (109, 16 files; `notifications.int.test.ts` 5 tests, incl. events queued before snapshots);
  `pnpm build` ✓; browser smoke as agency: pages load without console errors; the sandbox cannot reach `ws.pubb.io`, so the live
  path was not exercised here (fallback polling active).

#### Note (2026-12-09): migration drift fixed
`booking_change_session_id_idx` was created only in SQL (`…_booking_changes`), so `prisma migrate dev` on the owner's machine
generated an unnamed migration `20261209061432` dropping it. The index is now declared in the schema
(`@@index([sessionId], map: …)`); verified: `prisma migrate diff --from-config-datasource --to-schema` on a database built from
all migrations is empty (before the fix it produced the DROP INDEX). Rule: every index created in migration SQL that Prisma can
express must also be declared in the schema (partial indexes are fine — Prisma ignores them).

#### Next Action
1. This PR: CI green and no P1/security finding → merge; sync the owner's clone.
2. Owner check: with `PUBB_APP_SECRET` in the local `.env`, two browsers (agency + provider) should update without reload; emails
   appear in Mailpit (http://localhost:8025) while `pnpm worker` runs.
3. Sprint 10: dashboards & calendar.


### 2026-12-09 — Sprint 8
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 8 (booking lifecycle)

#### Current Branch
`feature/booking-lifecycle` (based on `main` `6874111`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.

#### Last Completed Task
Sprint 7 (PR #21): agency booking.

#### Current Task
SPR-008 → IN_REVIEW: booking lifecycle. Owner decisions 2026-12-09: agency changes of confirmed bookings need provider approval
(rejected → unchanged); price recalculated; only staff mark completed/no-show; no unit assignment for now.

#### Summary of Changes (SPR-008)
- Migration `…_booking_changes`: `booking_change` (one pending per booking, CHECKs, hold index), `resource_allocation.change_id`.
- `bookings.ts`: `plan` takes an optional `Credit` (the booking's own seats and same-range units) and returns `heldSeats` /
  `extraAllocations`; `release` only touches the booking's own allocations; change helpers (`releaseChange`,
  `discardPendingChange`); views carry `version` and `pendingChange`; cancel discards a pending change; the expiry job also expires
  change requests (sessions locked in id order); `needsDecision` list filter; pending count includes change requests.
- `booking-lifecycle.ts`: `modifyBooking` (guest-only; APPLY = activity share lock → sessions in id order → release → plan → write,
  rolls back if it does not fit; REQUEST = credit plan, change row + extra allocations + held seats), `quoteBookingChange`,
  `approveBookingChange` (re-plans after releasing both, keeps the agency's quoted prices), `rejectBookingChange`,
  `withdrawBookingChange`, `markBookingOutcome`, `getBookingHistory` (audit module `auditTrail` + identity `userNames`).
- Sessions referenced by change requests are never deleted; cancelling a session counts pending change requests.
- API: `PATCH /bookings/{id}`, `/quote-change`, `/change/approve|reject|withdraw`, `/complete`, `/no-show`, `/history`; OpenAPI.
- UI: edit page (booking form in edit mode; slot sent only when changed; agency hint for change requests), detail with change panel,
  Onayla/Reddet for changes, Geri çek, Tamamlandı/Gelmedi, Geçmiş; list badge "Değişiklik talebi", filters incl. Tamamlandı,
  "Onay bekleyen" from today over the whole horizon.
- PR #21 P2 (pending view anchored to today) done here.
- PR #22 review P2s fixed in the follow-up PR: cancel/reject/withdraw/outcome lock both sessions (booking's and change's) in id
  order; guest-only edits save without a new quote; a manual total is sent only when edited (recalculated after slot changes);
  approval refused after the booking started and change holds end at the booking start; no-show releases places; people count of
  resource bookings editable (participant bookings → 422 `PARTICIPANTS_FROM_LINES`).
- Commands: `pnpm check` ✓ (151 unit); `pnpm test:integration` ✓ (104, 15 files; `booking-lifecycle.int.test.ts` 8 tests);
  browser run: agency books 2 adults → provider confirms → agency edits to 3 → change request (held, deadline shown) → provider
  list "Onay bekleyen" with badge → approve → 3 adults 13.500 TL, history of 4 entries.

#### Next Action
1. This PR: CI green and no P1/security finding → merge; sync the owner's clone.
2. Sprint 9: notifications (Turkish e-mails for requests/decisions) and realtime refresh (Pubb).


### 2026-12-09 — Sprint 7
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-09, Sprint 7 (agency booking)

#### Current Branch
`feature/agency-booking` (based on `main` `1538a5a`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy` (or `pnpm db:migrate`),
  `pnpm db:seed`, `pnpm dev`, `pnpm worker`. After pulling new migrations: `pnpm db:migrate` + `pnpm db:generate`, then restart dev.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it is preserved (stash/pop) when updating and
  never committed.

#### Last Completed Task
Sprint 6 (PR #19) and the dev seed (PR #20: `pnpm db:seed`, test accounts with password = email).

#### Current Task
SPR-007 → IN_REVIEW: agency booking. Owner decision 2026-12-09: no partnerships for now; every agency sees every active provider.

#### Summary of Changes (SPR-007)
- Migration `…_agency_bookings`: `booking.cancel_source` enum + CHECK (set iff CANCELLED), CHECK pending ⇒ hold + agency,
  indexes `(agency_organization_id, starts_at)` and pending holds.
- organizations `directory.ts`: `listProviders` (agencies), `activeProvider` (share-locks the profile in a transaction, so a
  suspension cannot interleave with a booking), `organizationNames`.
- catalog: `listSellableActivities`, `getSellableActivity` (ACTIVE only), `activityNames`.
- reservations: `agency-catalog.ts` (reduced `OfferView` with today's prices); availability split into authorization + calculation
  (`agencySessionAvailability` shows open times only, `agencyRentalAvailability`); bookings: one create path for staff and agencies
  (agency → PENDING, `hold_expires_at` = min(now + 24 h, start − cut-off), idempotency keys namespaced `agency:{id}:` / `own:`),
  `quoteAgencyBooking`, `confirmBooking` (409 `HOLD_EXPIRED` after the deadline), `rejectBooking`, kind-aware `cancelBooking`
  (agency: own bookings; confirmed only until the cancellation cut-off), `expireHeldBookings` (worker, every minute, SKIP LOCKED),
  audit entries in the provider's and the agency's log, kind-aware reads, cursor pagination (`{ data, nextCursor }`, P2 from S6),
  `countPendingBookings`.
- API: `/providers…` (7 routes), `/bookings/{id}/confirm|reject`; OpenAPI updated.
- UI: agency nav (Randevular, Organizasyonlar), provider directory, provider page with activity cards, booking request form (same
  form as staff, `apiBase`), bookings list for both kinds with status filter and pages, detail with hold deadline, confirm/reject
  (provider) and cancel source; provider start page shows pending requests; agency start page links to providers.
- `pnpm db:seed` also creates sample activities (balloon with daily 06:00/07:00 times, ATV rental) through the normal use cases.
- PR #21 review: P1 fixed — migration `…_prefix_staff_idempotency_keys` prefixes every existing staff key exactly once with
  `own:` (unique index dropped and rebuilt around one UPDATE inside a locked transaction, so overlapping legacy keys cannot
  collide); verified by replaying the SQL migrations on a scratch database with keys `abc`, `own:abc` and a crafted
  temporary-looking key → all prefixed once, index rebuilt; `prisma migrate deploy` on a fresh database ✓. The worker drains overdue holds in batches of 100
  (max 50 per minute). P2s fixed: the pending filter spans the whole
  horizon (matches the start page count), the expiry job locks sessions in id order, exact cancellation cut-off on offer cards.
- Commands: `pnpm check` ✓ (151 unit); `pnpm test:integration` ✓ (96, 14 files; new `agency-bookings.int.test.ts` 7 tests);
  `pnpm build` ✓; browser run (Chrome via Playwright): acente@ → Kapadokya Balon (Test) → 06:00, 3 adults → 13.500 TL request
  JLVW-9QT5 PENDING (hold until 00:28 next day) → organizasyon@ start page "1 onay bekleyen talep" → confirm → agency sees Onaylı.

#### Next Action
1. This PR: CI green and no P1/security finding → merge; sync the owner's clone.
2. Sprint 8: booking lifecycle (modify by staff and agency, complete/no-show, unit assignment), notifications in S9.


### 2026-12-08 — Sprint 6
#### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-08, Sprint 4b (model correction)

#### Current Branch
`feature/SPR-006-bookings` (based on `main` `f4f7013`).

#### Working Agreement (owner, 2026-12-08)
- "Seçenek A": the agent develops, opens PRs and merges them itself; the owner is asked only for important decisions.
- Merge rule: CI green and no open P1/security finding → merge; P2/P3 answered and collected into the next PR.
- Owner runs locally: `docker compose up -d`, `pnpm install`, `pnpm db:generate`, `pnpm db:deploy`, `pnpm dev`, `pnpm worker`.
- The owner's local `AGENTS.md` carries an uncommitted block appended by `next dev`; it was preserved (stash/pop) when updating.

#### Last Completed Task
Sprint 5 (PRs #14–#17) and the UI wording change (PR #18: "randevu saati" / "randevu").

#### Current Task
SPR-006 → IN_REVIEW: booking engine. Owner decisions: 24 h hold for agency bookings (S7), lead guest name + phone, provider bookings
confirmed at once, list price snapshot with optional manual total.

#### Summary of Changes (SPR-006)
- Migration `…_bookings`: `booking`, `booking_line`, `resource_allocation` (+ CHECKs, active-allocation index).
- `reservations/domain/booking.ts` (seats, units needed per requirement, limits, references) + tests.
- `reservations/application/busy.ts`: unavailability + active allocations; ordered pool locks. Used by availability, bookings and
  resource changes (pool shrink/retire/unavailability now respect bookings; archiving a pool with upcoming bookings → 409).
- `reservations/application/bookings.ts`: `plan` (activity FOR SHARE via catalog `readActivityForBooking` → session FOR UPDATE →
  pools FOR UPDATE → free units → price snapshot via `priceTableInTx`), `quoteBooking` (rolled-back plan), `createDirectBooking`
  (idempotency key + request hash, race-safe), `cancelBooking` (releases allocations and seats), list/detail.
- API `/bookings`, `/bookings/quote`, `/bookings/{id}`, `/bookings/{id}/cancel` + OpenAPI. UI: Randevular (list, new, detail).
- PR #19 review fixes: per-key advisory lock makes concurrent idempotent retries return the booking (even when it took the last
  places); the form keeps its idempotency key after server errors (P1); sessions referenced by any booking are never deleted by plan
  sync/mode change, cancelling a session checks active bookings (resource bookings take no seats), duration moves skip sessions with
  active bookings. Collected P2: paginate the bookings list (currently capped at 1000 per window).
- `formatLira`/`parseLira` moved to `src/features/shared/money.ts` (usable from server components).
- Commands: `pnpm check` ✓ (149 unit); `pnpm test:integration` ✓ (87); `pnpm build` ✓; browser: balloon 06:30, 3 adults → 7.500 TL,
  booking WKQE-FB6D confirmed, listed.
- Note: a stray `/migration.sql` in the sandbox root (an empty-variable `cat >>`) could not be removed by the agent (safety check);
  it is outside the repo and harmless.

#### Previous summary (SPR-005-T003)
- Migration `…_activity_prices`: `activity_price` (category code or null per resource, optional season dates, amount in kuruş),
  CHECKs, partial unique default, GiST no-overlap per category.
- `catalog/domain/pricing.ts` (table validation, `resolvePrice`, `missingDefaults`) + unit tests; `catalog/application/prices.ts`
  (`getPrices`, `replacePrices` under the activity lock with audit, `priceOn` for S6/S7). Category replacement drops prices of
  removed codes; a booking-unit change drops prices of the other unit.
- API `GET/PUT /activities/{id}/prices` + OpenAPI. UI: "Fiyatlar (TL)" in the activity editor (defaults, seasons, TL parsing).
- PR #15 P2s: 00:00 end only means midnight on the following day; rental check clears results on edit and ignores stale replies.
- Incident (no impact): a `git rebase --onto origin/main` used a stale `origin/main` in the sandbox clone and landed on an old
  commit; work was backed up to /tmp, the branch rebuilt on `FETCH_HEAD`, and `origin/main` updated. Use `git fetch origin main`
  + `FETCH_HEAD` in this sandbox.
- Commands: `pnpm check` ✓; `prices.int.test.ts` ✓ (4); full suite + build (see PR).

#### Previous summary (SPR-005-T002)
- `reservations/domain/availability.ts`: occupancy (preparation/buffer), free units (peak over the range), sellable amount from
  requirements, session remaining, rental rule checks (opening ranges incl. until 24:00, duration, step) + unit tests.
- `reservations/application/availability.ts`: `sessionAvailability` (per session: remaining, bookable, reason) and
  `rentalAvailability` (remaining + reasons); one query for requirements/pools and one for unavailability windows; allocations
  join in S6. API `/activities/{id}/availability/sessions|rental` + OpenAPI.
- UI: rental check on the activity page; remaining places on the sessions page; notice when the activity is not active.
- PR #14 P2s: `syncActivity` reconciles all plans of an activity (shared sessions keep identity/cap, handed over to the
  remaining plan); OpenAPI declares `from`/`to` for the sessions list.
- Commands: `pnpm check` ✓ (139 unit); `availability.int.test.ts` ✓ (3); `sessions.int.test.ts` ✓ (8); full suite + build (see PR).

#### Previous summary (SPR-005-T001)
- Migration `…_schedules_sessions`: `schedule`, `activity_session` (Better Auth owns `session`), CHECKs, unique `(activity_id, starts_at)`.
- `reservations/domain/schedule.ts` (dates, ISO weekdays, occurrences, `SESSION_HORIZON_DAYS = 90`) + unit tests.
- `reservations/application/sessions.ts`: plans CRUD with sync (create missing, remove future OPEN unbooked sessions not in the plan),
  stand-alone sessions, close/reopen/cancel/cap with lock + audit, `onActivityTimingChanged` (duration moves future unbooked sessions;
  leaving SESSION mode removes plans/sessions) via a new `afterUpdate` hook of catalog `updateActivity`, `rollSessionsForward` (worker,
  hourly). All writes lock the activity row (`lockActivity`, now also returning mode/duration/session capacity).
- API: `/activities/{id}/schedules`, `/schedules/{id}`, `/activities/{id}/sessions`, `/sessions/{id}`; `readQuery` helper; OpenAPI.
- UI: `/activities/{id}/sessions` (plans with edit/delete, week view with close/reopen/cancel, one-off session form); link from the
  activity editor. PR #13 P2 fixed: opening ranges keep their order while editing (sorted when saving).
- Commands: `pnpm check` ✓ (134 unit); `sessions.int.test.ts` ✓ (7); full `pnpm test:integration` and `pnpm build` (see PR).

#### Previous summary (SPR-004B-T003)
- `authorizeForKind(ctx, kind, permission?)` in the organizations contract: kind before permission (consistent `KIND_REQUIRED`);
  used by catalog activities, resources and activity setup.
- Platform-admin list/detail reads audited (`platform.organizations_listed`, `organization.viewed`); admin audits use actor
  type `PLATFORM_ADMIN`.
- `participantLimitsValid` (domain) checked on the merged activity → 422 `MIN_ABOVE_MAX`.
- Requirements naming an archived pool → 409 `POOL_ARCHIVED` (with `poolIds`); editor labels archived pools.
- Opening-hours editor: several ranges per weekday (add/remove), sorted.
- `ProviderOnlyNotice` for agencies on activities/resources/booking-rules pages (no bare 404).
- next-themes script: client copy marked `application/json` (React 19 warning gone).
- Commands: `pnpm check` ✓ (130 unit); `pnpm test:integration` ✓ (64); `pnpm build` ✓; browser run (two Monday ranges saved and
  reloaded, min>max message, agency notice, no console warnings).

#### Summary of Changes (SPR-004B-T002)
- Better Auth `disableSignUp`; `/sign-up`, `/onboarding`, invitations (API, pages, email, outbox handler) removed.
- identity `accounts.ts`: `findOrCreateUser` (advisory lock per email, verified), `issueSetPasswordLink` (Better Auth reset token,
  7 days, only while no password, replaces earlier links), `requirePlatformAdmin` (404 otherwise). `/set-password` page.
- organizations `platform-admin.ts`: create organization/agency + owner (existing user without organization attached; one
  organization per user → 409 `USER_HAS_ORGANIZATION`), list, detail with `passwordSet`, suspend/reactivate (audited), member links.
  `members.ts`: `addMember` (name, email, role; new addresses only → 409 `EMAIL_IN_USE`) + `issueMemberSetPasswordLink`
  (under member locks with actor revalidation; managers cannot issue links for owners). Links are issued inside the
  provisioning transaction; platform-admin accounts can never be attached or linked by tenants (PR #12 review P1s).
- `/admin` panel (list, create, detail); team page "Kişi ekle" with link box; switcher only with several organizations;
  `/no-organization` page; `pnpm admin:create` CLI (bundled as `dist/create-platform-admin.mjs`, copied into the image).
- Tests: integration helpers create users through set-password links and organizations through the admin API.
- Collected P2: audit platform-admin reads (list/detail) — next PR (SPR-004B-T003).
- Commands: `pnpm check` ✓ (129 unit); `pnpm test:integration` ✓ (63); `pnpm build` ✓; `pnpm admin:create` ✓; browser run: admin
  sets password → creates provider + agency → owner sets password, lands in workspace (no switcher) → adds staff → staff signs in;
  staff `/admin` 404; `/sign-up` 404; suspend → API 403 → reactivate.

#### Summary of Changes (SPR-004B-T001)
- Migration `20261208150000_tenant_kinds_turkish`: enum `organization_kind`; `kind` derived from old capabilities (OPERATOR → PROVIDER,
  else AGENCY); drops `capabilities`, `country`, `time_zone`, `default_currency`, `default_locale`; `{tr,en}` JSON texts → text (Turkish,
  English fallback).
- `requiredKind()` / `requireKind()` replace capabilities (403 `KIND_REQUIRED`); `partnership:*` permissions removed.
- `src/shared/locale.ts` constants; English catalogue, language switcher and messages parity test removed; emails Turkish only.
- UI: organization form with kind radio (create only, read-only afterwards); single Turkish text fields in activity forms;
  "Organizasyon"/"Acente" labels.
- Docs: ADR-0012, BUSINESS_RULES §2–3, DATABASE_DESIGN, API_CONTRACT, ARCHITECTURE, SECURITY, UI_GUIDELINES, TD-012, ROADMAP (S4b), TASKS.

#### Previous summary (Sprint 4)
- Migration `…_resources`: `resource_pool`, `resource_unit`, `resource_unavailability` with CHECKs and a GiST exclusion per unit.
- `reservations` module (first part): `domain/capacity.ts` (`peakQuantity` sweep over half-open ranges), `application/resources.ts`
  (pool row lock serializes capacity changes; unit-tracking pools keep quantity = active units; unavailability never exceeds the pool;
  quantity/retire never below already-unavailable peak; audit for every change). Booking allocations join these checks in S6 (BR-CAP-06).
- `src/shared/zoned-time.ts`: wall time in the organization time zone ↔ UTC (no dependency); `Membership.timeZone`; `requireCapability`.
- API `/api/v1/resource-pools[/{id}[/units]]`, `/api/v1/resource-units/{id}`, `/api/v1/resource-unavailabilities[/{id}]` (UUID params → 404); OpenAPI.
- UI: "Kaynaklar" nav (operators), pool list + create, pool detail (settings, archive, units, unavailable periods).

#### Commands Executed (sandbox: Node 22, PostgreSQL 16, Redis)
- `pnpm check` ✓ (137 unit tests); `resources.int.test.ts` ✓ (7); `pnpm build` ✓.
- Browser run: create organization → create "ATV (tek kişilik)" × 12 → add 3-unit maintenance window (shown in Istanbul time) →
  10-unit overlap refused → shrinking to 2 refused → unit-tracked "Atlar" with two horses → unit window → retiring that horse refused.

#### PR 2 (activities) — summary
- Migration `…_catalog`: `activity` (ADR-0011 fields), `participant_category`, `catalog_settings`, `activity_resource_requirement` (reservations).
- `catalog` module: readiness rules (`domain/activity.ts`), activities/categories/settings use cases; `lockActivity` + `setActivityStatusInTx`
  for `reservations`, which owns requirements and composes activity detail/status (readiness re-checked under the activity lock; an
  ACTIVE activity can never be made unsellable; pools used by ACTIVE activities cannot be archived).
- UI: Aktiviteler list/create (mode + unit), editor (details, timing, opening hours, capacity, policies, categories, resources, readiness
  + status), Settings → Rezervasyon kuralları.
- PR #9 P2 follow-ups: explicit DST policy in `wallTimeToUtc`, OpenAPI `{id}` parameters, tracked quantity display, retired unit in form,
  delete re-check under lock. Removed an accidentally committed `dump.rdb` (sandbox Redis snapshot, test data only) and ignored `*.rdb`.
- Commands: `pnpm check` ✓ (143 unit); `pnpm test:integration` ✓; `pnpm build` ✓; browser run: rental by ATV count put on sale after pool +
  opening hours; balloon session with categories + session capacity; active guard; booking rules saved.

#### Next Action
1. This PR: CI green and no P1/security finding → merge.
2. Sprint 7: agency booking (agency browses providers/activities/availability, PENDING with 24 h hold, provider approves/rejects).


### Sprint 3 PR 2 (members, invitations, outbox)

#### Summary of Changes
- `outbox_event` table + `src/infrastructure/outbox/outbox.ts` (enqueue in the business transaction; SKIP LOCKED dispatch; backoff).
- Worker `src/worker/` bundled to `dist/worker.mjs` (esbuild, TD-033); in the image as `node worker.mjs`; CI runs it once against
  the migrated compose database.
- Members/invitations use cases (`organizations/application/members.ts`) with domain rules (`membership-rules.ts`): owner role
  reserved to owners, last owner protected under concurrency (member rows locked), self-leave, invitation replace/cancel/decline,
  single-use acceptance by the invited verified email, audit for every change, `MemberInvited` → email (tr/en by org locale).
- API: `/api/v1/members[/{id}]`, `/api/v1/invitations[/{id}]`, `/api/v1/me/invitations[/{id}[/accept|/decline]]`; route wrapper passes params.
- UI: Settings tabs (Organization, Team), team page (role change, remove/leave with inline confirm, invite, pending list),
  `/invitations/{id}` landing (sign-in with return), pending invitations on onboarding.
- Fixed in copied Untitled UI `select-native`: label and select shared one id.

#### Commands Executed (sandbox: Node 22, PostgreSQL 16, Redis)
- `pnpm check` ✓ (132 unit tests); `pnpm test:integration` ✓ (7 files / 48 tests); `pnpm build` ✓ (incl. worker bundle).
- Browser run with `next start` + `node dist/worker.mjs` + an SMTP sink: create organization → invite → worker sent the email →
  invitation link anonymously → sign-in with return → accept → member; last owner cannot leave; owner changes role and removes
  the member; removed user lands on onboarding; audit: created, invited, joined, role_changed, removed.



### Sprint 3 PR 1 (organizations core)

#### Summary of Changes
- Migration `20261208113355_organizations`: Better Auth `organization`, `member`, `invitation`, `session.active_organization_id`;
  `organization_profile` (capabilities CHECK: one or both of OPERATOR/PARTNER); `audit_log`.
- `organizations` module: domain (permissions, roles, capability rule, slug/time zone rules), application (`authorize`,
  `resolveOrganizationContext`, create/update/switch), contracts (`contracts/permissions.ts` separate to avoid an identity cycle).
- `audit` module: `recordAudit(tx, entry)` in the caller's transaction.
- Better Auth organization plugin enabled; its HTTP endpoints return 404 (server calls the plugin API directly).
- `authenticate()`: same-origin check for unsafe methods; context now carries the session's (unvalidated) active organization.
- API: `GET/POST /api/v1/organizations`, `GET/PATCH /api/v1/organization`, `POST /api/v1/me/active-organization`, `/me` extended; OpenAPI updated.
- UI: `/onboarding` (create organization; first run and "New organization"), organization switcher in the header,
  `/settings/organization` (read-only without `organization:update`).

#### Commands Executed (sandbox: Node 22, PostgreSQL 16, Redis)
- `pnpm check` ✓ (unit 129 tests); `pnpm test:integration` ✓ (6 files / 41 tests incl. `organizations.int.test.ts`); `pnpm build` ✓.
- Browser run (Playwright + Chrome, `next start`): sign-in without organization → /onboarding; required fields and capability
  required; create → home with capability badge; second organization via switcher; switch back; settings invalid country →
  error, then save; staff member sees read-only settings; audit rows `organization.created`, `organization.updated`.

#### Known Issues / Notes
- Members, invitations and the outbox/worker follow in the next PR (T007, T008).
- `audit_log` is insert-only by convention; DB-level REVOKE waits for separate DB roles (TD-013).



### Sprint 2 PR C (UI)

#### PR C — summary
- Owner decisions: TD-012 `next-intl` adopted; **no locale in URLs** (cookie `NEXT_LOCALE` → `Accept-Language` → Turkish).
- Tailwind 4.3.5 + Untitled UI free components copied into `src/ui/` (pinned commit and licenses in TECHNOLOGY_DECISIONS.md);
  self-hosted Inter; light/dark via next-themes (`.dark-mode`); React Aria `RouterProvider` for client navigation.
- Screens (`src/app/(auth)`, forms in `src/features/auth`): sign-in (unverified → resend), sign-up → check email (+ resend),
  forgot password, reset password (token / invalid link / mismatch), verify-email landing (success / invalid link).
  Signed-in users are redirected away from sign-in/up/forgot; `?next=` is restricted to same-origin paths (`safeNextPath`).
- Workspace shell `src/app/(app)` (session required → `/sign-in`): header with nav, language switcher, theme toggle, user menu + sign out;
  placeholder home (organizations come in Sprint 3).
- `localeFromHeaders` (shared) used by request context and account emails; password policy moved to `src/shared/password-policy.ts`.

#### Commands Executed (sandbox: Node 22, PostgreSQL 16)
- `pnpm check` ✓; `pnpm build` ✓; `pnpm test:integration` ✓.
- Browser run (Playwright + Chrome against `next start`): wrong password message, sign-up → check email, unverified sign-in → resend
  notice, sign-in → home (tr), switch to English, dark mode, user menu sign-out, forgot password, invalid reset token, mismatch then
  valid reset, `?next=//evil.example` → `/`, signed-in `/sign-in` → `/`, mobile layout. Found and fixed: the confirm field stayed
  invalid after a mismatch and blocked resubmission.

#### Known Issues
- Mailpit is not available in the sandbox; email links were exercised via the database (reset token) and integration tests.
- Only a placeholder logo/brand colour (Untitled UI default purple) until the owner provides a brand.



### Sprint 2 PR A/B (auth backend, rate limiting)

#### Summary of Changes (PR A)
- Better Auth 1.7.30 (`src/infrastructure/authentication/auth.ts`): email/password, verification required, 1 h single-use reset links that
  revoke sessions, 7-day sessions, UUIDv7 IDs, telemetry off, origin/CSRF checks forced on, `isPlatformAdmin` (input: false), emails sent in
  the background (tr/en templates, `src/infrastructure/email/*`, nodemailer SMTP).
- Route `/api/auth/[...all]` (lazy instance, no env at build time); `route()` wrapper → `x-request-id` + Problem Details.
- `identity` module: `getCurrentUser`, `authenticate` (request context); `GET /api/v1/me`; OpenAPI updated.
- Prisma `identity.prisma` + migration `20261208082201_identity` (user, session, account, verification).
- Env: `BETTER_AUTH_SECRET` (≥ 32 chars), `BETTER_AUTH_URL`, `SMTP_URL`, `EMAIL_FROM` (validated); CI `docker` job generates a secret.
- Spike test for the organization plugin; ADR-0008 updated (validated, still Proposed).

#### Commands Executed (sandbox: Node 22, PostgreSQL 16)
- `pnpm check` ✓ (typecheck, lint, format, depcruise, unit 15 files / 66 tests)
- `pnpm test:integration` ✓ 4 files / 22 tests (auth flows, health, probe, baseline)
- `pnpm db:deploy` ✓; `pnpm build` ✓; standalone smoke: sign-up 200, `/api/v1/me` 401 problem+json with `x-request-id`; SMTP outage only logged.

#### Known Issues
- Better Auth returns the created (unverified) user object on sign-up; acceptable (no session is issued).
- Mailpit is not available in the sandbox; email delivery is covered by an in-memory mailer in tests.

#### Pending Decisions
ADR-0001…0010 still `Proposed`; Q-01…Q-18; TD-009 (production email provider), TD-012 (i18n library), TD-014, TD-020, TD-032.

#### PR B (rate limiting) — summary
- `src/infrastructure/cache/rate-limit-store.ts` (fixed-window store; Redis count decides when available, plus requests served offline;
  fallback continues from the last observed shared count),
  `redis.ts` (`createRedisCounter`: atomic Lua counter with window ids, idempotent offline publication, lost-key restore and millisecond expiry, 500 ms command deadline, stalled connection destroyed, 5 s reconnect cooldown);
  Better Auth `rateLimit.customStorage` (per IP) + `hooks.before` (per hashed email).
- Review fixes: backend transitions keep the budget (unit tests: both directions, usage observed from other instances, partial budgets);
  stalled-Redis proxy test (bounded work, recovery, bounded shutdown).
- Integration tests need `TEST_REDIS_URL` (CI: redis service; global setup deletes only `akt:test:*` keys).
- Sandbox run: unit 17 files / 78 tests ✓, integration 5 files / 29 tests ✓ (also without a developer `.env`).

#### Next Action
1. PR B: CI + Inkspect clean → merge; add `TEST_REDIS_URL=redis://127.0.0.1:6379/1` to the owner's `.env`.
2. PR C: Tailwind v4 + Untitled UI shell, i18n (tr/en), auth screens (SPR-002-T005, T006).


### Sprint 1 close (2026-12-08)

### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-08, Sprint 1

### Current Branch
`main` at `101d247` — PR #2 (Sprint 1) squash-merged 2026-12-08. This closing note is on `docs/SPR-001-close`.

### Last Completed Task
SPR-001-T011 (Inkspect, merged in PR #1). Sprint 1 tasks T001–T010 implemented and verified as far as the sandbox allows → `IN_REVIEW`.

### Current Task
None in progress. Waiting for the owner's local Docker verification (SPR-001-T003, T008) and approval of Sprint 2.

### Task Status
Sprint 1: all tasks T001–T011 DONE (T003/T008 verified by CI job `docker` in PR #3).

### Summary of Changes
Next.js 16.5 + React 19.3 app skeleton (TypeScript 6.0 strict, pnpm 10.28), ESLint 10/Prettier/dependency-cruiser rules,
Docker Compose (PostgreSQL 17, Redis 8, Mailpit), Prisma 7.10 with `pg` adapter, multi-file schema, baseline migration (`btree_gist`),
shared kernel (`src/shared`: errors, RFC 9457 problem details, Money, UUIDv7, request context/locale, request ID, pagination),
env validation (`src/config/env.ts`), Pino logger with redaction, health endpoints, OpenAPI 3.1 document from Zod,
Vitest unit + integration projects (integration resets a `*_test` DB and applies migrations), Dockerfile, GitHub Actions CI.
Docs: AGENTS.md §4 fixed (`reservations` owns allocation, was `bookings`) and §13 commands; README getting started; TECHNOLOGY_DECISIONS versions/decisions; TASKS.

### Modified Files
New: `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`,
`.dependency-cruiser.cjs`, `vitest.config.ts`, `prisma.config.ts`, `prisma/schema/schema.prisma`, `prisma/migrations/**`, `docker-compose.yml`,
`Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `src/**`, `tests/integration/**`.
Changed: `.env.example`, `.gitignore`, `AGENTS.md`, `README.md`, `docs/development/{TASKS,PROJECT_STATE,HANDOFF,CHANGELOG,TECHNOLOGY_DECISIONS}.md`.

### Database Changes
Migration `20261208000000_baseline`: `CREATE EXTENSION IF NOT EXISTS btree_gist`. No tables yet.

### Commands Executed (agent sandbox: Node 22.23, pnpm 10.28, PostgreSQL 16.16 via apt; no Docker)
- `pnpm install` (lockfile created), `pnpm db:generate` ✓, `pnpm db:deploy` ✓
- `pnpm typecheck` ✓, `pnpm lint` ✓, `pnpm format:check` ✓, `pnpm depcruise` ✓ (26 modules, no violations)
- `pnpm test` → 13 files, 61 tests ✓; `pnpm test:integration` → 3 files, 9 tests ✓ (after review round 2)
- `TEST_DATABASE_URL=…/aktiverno_test pnpm test:integration` → 2 files, 5 tests ✓
- `pnpm build` ✓; standalone `node server.js` smoke test: `/api/health/live` 200, `/api/health/ready` 200 (`database: up`), `/api/v1/openapi.json` 200; SIGTERM stops the server.

### Build Results
Build ✓ in sandbox. Docker image **not built** (no Docker). CI not run yet.

### Test Results
Unit 61/61 ✓, integration 9/9 ✓ (PostgreSQL 16 in sandbox). PR #2 CI run on `5374df1`: `verify` ✓ (Node 24, PostgreSQL 17).

### Known Issues
- `binaries.prisma.sh` had to be allowed in the agent's network settings for Prisma engines (done by owner 2026-12-08).
- `prisma.config.ts` uses `env('DATABASE_URL')`, so `prisma generate` needs `DATABASE_URL` set (from `.env`, CI env or the Dockerfile dummy).
- ESLint 10: `eslint-plugin-react` / `jsx-a11y` declare peer `eslint ≤ 9`; lint runs cleanly. Revisit when plugins update.
- Prisma npm `latest` tag is an 8.0 RC; keep pinned to 7.10.1.
- Worker entrypoint deferred to Sprint 3 (outbox).

### Uncommitted Changes
None in the sandbox branch after the Sprint 1 commit. The owner's PC checkout (`C:\Github Projects\aktiverno`) is on `main` and does not have this branch yet.

### Pending Decisions
ADR-0001…0010 still `Proposed`; Q-01…Q-18; TD-009 (email provider), TD-012 (i18n library), TD-014 (hosting), TD-020 (proxy), TD-032 (Pubb data location).

### Review Round 1 (PR #2, commit `5374df1`)
CI ✓; local Inkspect: changes requested; Inkspect Cloud: changes requested; Codex: 1 finding. Fixed in the follow-up commit:
- P0 committed PostgreSQL password → Compose reads `POSTGRES_PASSWORD` from the git-ignored `.env`; `.env.example` has placeholders only;
  CI uses a per-run password; integration tests require `TEST_DATABASE_URL`. Sandbox DB password rotated (old one verified rejected).
  Local dev now uses `.env` (not `.env.local`) because Compose interpolation reads `.env`.
- Problem response headers normalized via `new Headers()` (record, Headers, tuple array) + tests.
- Root-level validation errors use the empty JSON Pointer.
- Pagination query schema is strict (unknown keys rejected).
- Readiness probes are bounded (3 s default); Redis probe settles on `end`/`close` + wall-clock deadline; pg pool `connectionTimeoutMillis` 5 s;
  test proves an unresponsive "PostgreSQL" yields `not_ready` quickly and leaves no open sockets.

### Review Round 3 (PR #2, commit `fd9cb69`)
CI ✓; local Inkspect and Inkspect Cloud: "No blocking issues found" (0 new, 0 continuing); Codex: no findings. Merged by owner approval.

### Review Round 2 (PR #2, commit `18e8570`)
CI ✓, both Inkspect checks ✓ (success) with 5 new P2 comments; Codex no new findings. Fixed in the follow-up commit:
- Readiness no longer uses the shared Prisma pool: `src/infrastructure/database/probe.ts` opens a dedicated pg connection whose socket is
  destroyed at the deadline, so a query stalled after authentication is cancelled and cannot exhaust the app pool.
  Integration test: a TCP proxy in front of the real DB stalls replies after the first query; 12 parallel probes return `not_ready` < 1.5 s,
  no client sockets remain, and probes succeed again after the stall ends.
- Integration setup clients have a 10 s connection deadline (`tests/integration/pg-client.ts`), tested against a silent server.
- Logger redacts top-level `accessToken`, `refreshToken`, `apiKey` (tests for six keys at two levels).
- UUIDv7 tests use an explicit clock and reset generator state (no real-date or order dependence).

### Working Agreement (owner, 2026-12-08)
- The owner does not run local setup steps; the agent does the development, creates local config and opens PRs (push + PR approved in general).
- The agent created `C:\Github Projects\aktiverno\.env` from `.env.example` with a random local PostgreSQL password (git-ignored; value not recorded anywhere).
- Docker verification (T003/T008) runs in CI job `docker` instead of on the owner's PC.

### Next Action
1. Merge PR #3 (CI `verify` + `docker` green, both Inkspect reviews clean).
3. Sprint 2 after approval: SPR-002-T001 Better Auth spike (validate ADR-0008), then T002–T008.


### Last Agent
Claude Code (Claude Opus 5.5) — 2026-12-07

### Current Branch
`feature/SPR-001-inkspect-setup` (PR to `main`). `main` = `851ed17` (Phase 0 docs, pushed 2026-12-08 with owner approval).

### Last Completed Task
SPR-000-T001 / T002 (repo inspection, agent instruction files). T003–T010 delivered and waiting for owner review (IN_REVIEW).

### Current Task
SPR-000-T011 — owner review of Phase 0 output.

### Task Status
Phase 0 documentation complete; waiting for owner approval. Do **not** start Sprint 1 without explicit approval.

### Summary of Changes
Created the Phase 0 documentation set: agent instructions, product/functional requirements, business rules with booking state machine and
open questions, architecture with Mermaid diagrams, database design with ERD and overbooking strategy, API conventions, security/KVKK,
UI guidelines, testing strategy, deployment architecture, technology decisions, ADR-0001…0010, roadmap and tasks.

Update 2026-12-07 14:30: owner clarified "Pub.io" = **Pubb** (pubb.io, github.com/pubbio) and approved **Inkspect** (github.com/inkspect-code-review/inkspect)
for AI code review. Verified both (Pubb docs/pricing, `@pubb/sdk` 0.3.0 on npm, MIT; Inkspect README/installation guide, MIT). Added ADR-0010 (realtime design),
TD-031/TD-032, task SPR-001-T011, and replaced all "Pub.io" references.

Update 2026-12-07 16:15: owner decided Inkspect runs locally in Docker (needs a tunnel for GitHub webhook/HTTPS origin); owner has the Pubb full plan.
Owner was asked to create the `aktiverno-dev` Pubb app and keep its credentials locally (not in chat/repo).

Update 2026-12-07 16:20: owner provided the `aktiverno-dev` Pubb app ID + public key and Pubb's integration prompt. Owner chose to **record only**
(no scaffolding yet): added `.env.example` (Pubb placeholders, secret empty), ADR-0010 updated (public `notifications` announcement channel kept
permanently per owner; wire protocol notes), task SPR-009-T001 with Pubb's verification criteria. Pubb integration is **not** implemented or verified.

Update 2026-12-08 00:55 (SPR-001-T011, pulled forward by owner): Inkspect installed on the owner's Windows PC (`C:\Github Projects\inkspect`,
pinned distribution commit c3e59f4, Docker Desktop updated — Compose 2.29.2 could not resolve `additional_contexts: service:api`).
Public origin via ngrok free static domain → `localhost:3002`. GitHub App `aktiverno-inkspect` (sign-in + repository access, single App),
provider `inkspect` (Inkspect Cloud key), separate Pubb app for Inkspect. All containers healthy; one-off jobs exited. GitHub sign-in works;
App installed on `fatkarsoft/aktiverno` only and the repo appears in Inkspect (repository is **public**). Indexing/review not verified yet —
the GitHub repo is still empty. Remaining: push Phase 0, open a test PR, confirm an Inkspect review. Note: one GitHub client secret was exposed
in a chat screenshot and is still in use; owner was advised to rotate it.

Update 2026-12-08 09:35: local indexing fixed (Qdrant loopback workaround, see DEPLOYMENT.md §8 known issues); repository indexed.
Pushed a docs commit to PR #1: local Inkspect check `Inkspect` (app `aktiverno-inkspect`) completed **success** — "No blocking issues found" on `7e3282e`
(https://github.com/fatkarsoft/aktiverno/pull/1). SPR-001-T011 DONE. Inkspect Cloud (`inkspectsi[bot]`) and Codex also review PRs.
Next: owner decides whether to merge PR #1 and whether to keep all three reviewers; then answers open questions and approves Sprint 1.

### Modified Files
All new (untracked):
`AGENTS.md`, `CLAUDE.md`, `README.md`, `.gitignore`, `.gitattributes`, `.env.example`,
`docs/{PRODUCT_REQUIREMENTS,FUNCTIONAL_REQUIREMENTS,BUSINESS_RULES,ARCHITECTURE,DATABASE_DESIGN,API_CONTRACT,SECURITY,UI_GUIDELINES,TESTING_STRATEGY,DEPLOYMENT}.md`,
`docs/adr/README.md`, `docs/adr/ADR-0001…0010-*.md`,
`docs/development/{ROADMAP,TASKS,PROJECT_STATE,HANDOFF,CHANGELOG,TECHNOLOGY_DECISIONS}.md`.

### Database Changes
None.

### Commands Executed
- `git clone https://github.com/fatkarsoft/aktiverno.git` (into `C:\Github Projects\aktiverno`) — empty repository warning, expected.
- `git status -sb`, `git branch -a` — branch `main`, no commits.
- Tool check in the agent's Linux sandbox (not the owner's Windows host): node v22, npm 10; no docker/psql/redis-cli there.
- Web research for technology verification (see TECHNOLOGY_DECISIONS.md).

### Build Results
N/A — no application code.

### Test Results
N/A — no tests.

### Known Issues
- The owner's Windows development environment (Node, pnpm, Docker Desktop, Git versions) was **not** inspected — the agent's shell runs in a Linux sandbox with access to the repo folder only. Verify at the start of Sprint 1.
- File deletion inside the connected folder is disabled for the Claude desktop bridge by default; Git commits from Claude may need deletion permission (git removes lock files).

### Uncommitted Changes
None after the PR commit. Phase 0 committed to `main` (`851ed17`); Inkspect setup notes committed on `feature/SPR-001-inkspect-setup`.
Commits are authored as `fatkarsoft <fatkarsoft@users.noreply.github.com>`. Pushes go through the cloud agent session (the owner's PC shell has no GitHub credentials): commit locally → git bundle → push.

### Pending Decisions
See PROJECT_STATE.md → Pending decisions (Q-01…Q-18, TD-004/009/012/014/020/030/031/032, ADR approvals).

### Next Action
Owner: review docs and answer open questions. Agent (after approval): update docs with answers → commit Phase 0 (`docs: add phase 0 architecture and agent documentation [SPR-000-T012]`) → push if approved → start SPR-001-T001.

## Dev seed (test accounts)

`pnpm db:seed` (development only, refuses `NODE_ENV=production`, not in the Docker image) creates/resets local test
accounts whose password equals their email: `admin@aktiverno.test` (platform admin), `organizasyon@aktiverno.test`
(owner, Kapadokya Balon (Test)), `personel@aktiverno.test` (reservationStaff, same provider), `atv@aktiverno.test`
(owner, Ege ATV Safari (Test)), `acente@aktiverno.test` (owner, Gökhan Turizm (Test), agency). Idempotent.
Verified: ran twice against local PostgreSQL; `verifyPassword` succeeds for every account.
