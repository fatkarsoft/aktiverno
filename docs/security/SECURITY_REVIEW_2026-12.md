# Security review — December 2026 (SPR-013-T006)

Scope: the whole system as of `main` `7eb2e72` — web app and `/api/v1` (Next.js), Better Auth, platform administration and
support access, outbox worker (e-mail, push), Pubb realtime, mobile app (`mobile/`), configuration, Docker.
Baseline: OWASP ASVS 4.0.3 Level 2 as a guideline (SECURITY.md), OWASP API Security Top 10.
Method: code reading of every route and use case, a tenant-isolation sweep test, a production build checked in a
browser, `pnpm audit --prod`. Reviewer: Claude Code. This is a first pass; a review by a second person (or Inkspect when
credits return) is recommended before go-live.

Severity: **High** (exploitable, data or account at risk) · **Medium** (weakens a defence, needs other conditions) ·
**Low** (hardening, hygiene) · **Info**.

## 1. Findings and status

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| F-01 | Medium | Web (ASVS 14.4) | No HTTP security headers: no Content-Security-Policy, no `frame-ancestors`/`X-Frame-Options` (clickjacking of signed-in pages), no HSTS, `nosniff`, Referrer- or Permissions-Policy, although SECURITY.md §4 requires them. | **Fixed** — `src/config/security-headers.ts` via `next.config.ts` on every response; HSTS in production only. Production build checked in Chromium: sign-in and eight provider pages load with 0 CSP violations. |
| F-02 | Medium | API (ASVS 13.1.3, API4) | Request bodies had no size limit: `/api/v1` read whole JSON bodies and `/api/auth` passed bodies to Better Auth unread, so a large body was held in memory per request. | **Fixed** — `/api/v1` bodies capped at 64 KiB, `/api/auth` at 16 KiB, checked against `Content-Length` and while streaming; 413 `PAYLOAD_TOO_LARGE`. |
| F-03 | Low | Logs (ASVS 7.1.1) | Unexpected errors were logged with their message. Prisma validation errors print query arguments (guest names, phones) and SMTP errors the recipient address, past the key-based redaction. | **Fixed** — logger error serializer keeps type, code and stack frames of Prisma and mail errors but drops their message. |
| F-04 | Low | Auth | Better Auth `/update-user` accepted names of any length (shown to other organizations and in e-mails) and any avatar URL length. | **Fixed** — name 1–120 characters (as staff-entered names), image ≤ 2048 characters. |
| F-05 | Low | API | `GET /resource-pools/{id}/units` answered 200 with an empty list for another organization's pool instead of 404 (no data leaked; inconsistent with "invisible = 404"). | **Fixed** — 404 like the other pool endpoints. |
| F-06 | Low | API (ASVS 5.1.4) | Three request schemas accepted unknown fields (`POST /me/devices`, support-access start, admin user update). | **Fixed** — `.strict()`. |
| F-07 | Low | Mobile (ASVS 9.1.1) | A store build would accept an `http://` `EXPO_PUBLIC_API_URL`, sending the session token in clear text. | **Fixed** — non-development builds require `https://`. |
| F-08 | Low | Dependencies | `pnpm audit --prod`: `effect` ≤ 3.22.0 (ReDoS, GHSA-7589-6fvf-x4pw) through `prisma → @prisma/config` (CLI/config, not reachable from requests). | **Fixed** — pnpm override `effect@3.22.6`; `prisma validate` and `generate` pass; audit clean. |
| F-09 | Medium | API (API4) | No rate limits on `/api/v1` (only `/api/auth` is limited). A signed-in user can send unlimited writes, searches and CSV exports. | Open → SPR-013-T007. |
| F-10 | Medium | Auth (ASVS 2.1.7) | New passwords are not checked against breached-password lists. | Open — decision needed (R-01). |
| F-11 | Medium | Auth (ASVS 3.3.2) | Sessions slide: 7 days, renewed daily while used, with no absolute lifetime. | Open — decision needed (R-02). |
| F-12 | Low | Web (ASVS 14.4.3) | The CSP still allows inline scripts (`'unsafe-inline'`) because Next.js inlines its bootstrap; XSS defence rests on React escaping. | Open — R-03. |
| F-13 | Low | Admin | Platform admins sign in with a password only. | Open — decision needed (R-04). |
| F-14 | Info | Members | Adding a member answers 409 `EMAIL_IN_USE` when the address has an account, so owners/managers can learn whether an address is registered (by design, SECURITY.md §1). | Accepted. |
| F-15 | Info | Push | `POST /me/devices` moves a token to the caller's session if it was registered elsewhere (one phone, one user). Someone who knows another phone's Expo token could redirect booking-number pushes. Tokens are random and only on the phone. | Accepted; revisit with EAS (T006). |
| F-16 | Info | API | `GET /api/v1/openapi.json` is public (no secrets; describes the API). | Accepted; may be gated at the proxy in production. |

## 2. What was checked and holds

**Authentication and sessions (V2, V3).** No public sign-up; accounts by admins or owners/managers; set-password links
one-time, only while no password is set, never for platform admins; reset revokes sessions; per-IP and per-email limits on
auth endpoints in Redis with fail-closed fallback; identical answers for known and unknown e-mails; blocked accounts lose
sessions and cannot sign in. Cookies `HttpOnly`, `Secure` in production, `SameSite=Lax`, prefixed. `isPlatformAdmin` and
`disabledAt` are `input: false`. Better Auth organization endpoints are closed over HTTP (`/organization/*` → 404); our
use cases are the only way to change memberships.

**CSRF (V4.2.2, V13.2.3).** `/api/auth` uses Better Auth's origin check; `/api/v1` writes require `Origin` = app origin,
`Sec-Fetch-Site: same-origin`, or the mobile app's `expo-origin` (a custom header a cross-site page cannot send without a
preflight, which the server never grants).

**Access control and tenant isolation (V4, API1, API3, API5).** Every protected route calls `authenticate()`; every
use case resolves the active membership from the session, then permission, kind and ownership; tenant filters come
from the server-side context. New sweep test `tests/integration/tenant-isolation.int.test.ts`: a provider uses another
provider's activity, pool, unit, unavailability, booking and member IDs in 29 calls (including a cross-tenant pool
reference and bookings on a foreign activity) → all 404, nothing changed; an agency uses another agency's booking in 6
calls, and a provider's draft activity or an activity under the wrong provider in 3 → 404. Agencies cannot change prices (403). Platform admin endpoints answer
404 to non-admins and are audited; support access is time-boxed, read-only and audited.

**Input and output (V5).** Zod at every edge; raw SQL only through `Prisma.sql` (lint rule; no `Unsafe` calls in
source); HTML e-mails escape every value; CSV exports neutralise formula cells; no `dangerouslySetInnerHTML` with data.

**Errors and logging (V7).** Problem Details without internals; unexpected errors hidden behind `INTERNAL` with a request
id; pino redaction of credentials and personal-data keys plus the new error serializer.

**Realtime, worker, push (V8, V13).** Pubb: private channels signed only for the active organization or a provider's
availability channel; payloads carry IDs only; `PUBB_APP_SECRET` server-only. Outbox jobs re-read state per tenant.
Push text is the booking number only; tokens are dropped with the session.

**Mobile (MASVS-STORAGE, -NETWORK).** Session token in `expo-secure-store`; requests send it as a header with
`credentials: 'omit'`; development logs print status codes only; `tel:` links are digits-only; deep links only open
screens that load data through the API with the user's session; admin features are not in the app.

**Configuration and deployment (V14).** Docker runtime as a non-root user, `NODE_ENV=production`, `poweredByHeader`
off; local services bound to 127.0.0.1; secrets only in environment variables, `.env` and Redis dumps ignored by git.

## 3. Recommendations needing a decision

| ID | Proposal | Cost / effect |
|---|---|---|
| R-01 | Breached-password check on set and reset (Better Auth `haveIBeenPwned` plugin, k-anonymity: only 5 hash characters leave the server). | New outbound dependency on api.pwnedpasswords.com; free. |
| R-02 | Absolute session lifetime of 30 days (sign in again after 30 days even when active), in the session hook. | Users sign in again monthly, also on the phone. |
| R-03 | Nonce-based CSP for scripts (Next.js `proxy.ts` sets a per-request nonce). | Pages render dynamically; small performance cost; needs a browser test of every page. |
| R-04 | Two-factor sign-in (TOTP) for platform admins, optional for organization owners (Better Auth `twoFactor` plugin). | New screens on web and app; admin accounts are the most powerful. |

## 4. Verification of this change

- `pnpm check` (typecheck, lint, format, depcruise, unit tests incl. new header, body-limit and logger tests).
- `pnpm test:integration` (incl. new `tenant-isolation` and `request-limits` suites).
- `pnpm build`, production server checked in Chromium (0 CSP violations on sign-in, home, bookings, calendar,
  activities, resources, reports, organization settings, new booking).
- `pnpm audit --prod`: no known vulnerabilities.
