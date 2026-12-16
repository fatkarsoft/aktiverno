# Security

Status: **[PROPOSED]**. Baseline: OWASP ASVS 4.x Level 2 as a guideline, OWASP Top 10 and OWASP API Security Top 10.

## 1. Authentication (Better Auth)

- Email + password. **No public sign-up** (ADR-0012; Better Auth `disableSignUp`): accounts are created by a platform admin (with a
  new organization or agency) or by an organization owner/manager (`member:invite`), created as verified.
- **Set-password links**: a one-time Better Auth reset token (`verification` row), valid 7 days, issued only while the account has no
  password (409 `PASSWORD_ALREADY_SET` afterwards — whoever issues links cannot take over an account that is in use; such users use
  "forgot password"), and in the same transaction as the authorization checks (member locks, actor revalidation). Tenants can add
  only new email addresses (409 `EMAIL_IN_USE`) and never obtain links for platform-admin accounts. Issuing a new link invalidates earlier ones; links are shown once to the issuer (emailed in a later sprint) and
  never logged. Setting the password goes through Better Auth `/reset-password` (hashing, rate limits, session revocation).
- Platform admin bootstrap: `pnpm admin:create --email … --name …` (CLI on the server, ADR-0012); there is no UI or API to grant the flag.
- Password hashing: Better Auth default (scrypt); minimum length 10, breached-password check considered later.
- Sessions: HTTP-only, `Secure`, `SameSite=Lax` cookies; session expiry and rotation per Better Auth config; "sign out all sessions".
- Brute-force protection (SPR-002-T004, `src/infrastructure/authentication/auth.ts`): Better Auth rate limiting on all `/api/auth/*` endpoints
  per client IP, plus a per-email limit (any IP). Counters live in Redis (one atomic Lua script per request, millisecond expiry), keys are
  `akt:{env}:auth:rl:…` with **SHA-256-hashed emails** (no personal data in Redis). While Redis answers, its count decides (exact across
  instances). Each shared window has an id; every request carries what the instance knows (last observed window and its usage, plus
  requests served offline) and Redis reconciles it atomically: offline usage is published exactly once per instance (idempotent under
  concurrency and retries, even if other instances advanced the count), a key lost inside a known window (restart/eviction) is restored
  with its original expiry (higher snapshots from other instances add only the difference), a key recreated from offline usage expires
  with that offline window, and late replies from an older window are ignored. If Redis is down the instance continues from its known usage
  (fail closed per instance — usage by other instances that this instance never observed is not known locally). A Redis connection that
  stalls is destroyed on the first command timeout (500 ms) and recreated after a 5 s cooldown. Responses: 429 + `X-Retry-After`.

  Accounting bias under faults (deliberate): reconciliation never _under_-counts what an instance knows, but it may _over_-count in
  two rare fault cases, which can only make a limit trip earlier within the same window, never later: (1) a Redis call that timed out
  may still have executed, and the request is also counted as offline usage; (2) after a key loss, a restored snapshot may already
  contain another instance's offline publications, which that instance publishes again into the recreated key. Exact idempotency for
  these cases would need per-request ids in Redis; for brute-force limits the fail-closed bias is the intended trade-off.

  | Endpoint | Per IP | Per email |
  |---|---|---|
  | `/sign-in/email` | 10 / 1 min | 10 / 15 min |
  | `/request-password-reset` | 5 / 15 min | 3 / 15 min |
  | `/send-verification-email` | 5 / 15 min | 3 / 15 min |
  | `/reset-password` | 10 / 15 min | – |
  | other auth endpoints | 100 / 1 min | – |

  The client IP is read from `X-Forwarded-For`; the production reverse proxy must overwrite (not append to) this header
  (docs/DEPLOYMENT.md). Without a trusted IP, Better Auth falls back to one shared bucket per path.
- Email enumeration: there is no sign-up endpoint; password-reset responses are identical for known and unknown emails; emails are sent in the background so timing does not leak existence (tested).
- CSRF: Better Auth validates `Origin` against `BETTER_AUTH_URL` for cookie-authenticated POSTs; forced on even when `NODE_ENV=test`.
  Outside production the local dev server (http://localhost:3030, http://127.0.0.1:3030) is accepted as well, so a tunnel
  address in `BETTER_AUTH_URL` does not lock out localhost (`appOrigins`, 2026-12-09); production accepts only `BETTER_AUTH_URL`.
  `/api/v1` writes (POST/PUT/PATCH/DELETE) apply the same rule in `authenticate()` (`Origin` must equal the app origin, or
  `Sec-Fetch-Site: same-origin` when Origin is absent); session cookies are also `SameSite=Lax`.
- Mobile app (ADR-0017): native requests carry no `Origin`; they send `expo-origin` with the app's own origin
  (`aktiverno://`, and Expo Go `exp://…` outside production). Better Auth's Expo plugin turns it into `Origin` for
  `/api/auth` (trusted origins include these), and `/api/v1` writes accept it only when no `Origin` is present (a browser
  `Origin` always wins). A cross-site page cannot send that custom header without a CORS preflight, which the server
  never allows. The session cookie is kept in the device's secure storage and sent in the `Cookie` header.
  Redirect/callback URLs outside the app are rejected (tested).
- Implemented in Sprint 2 (`src/infrastructure/authentication/auth.ts`): verification required before sign-in, reset links valid 1 h and
  single-use, password reset revokes all sessions, `isPlatformAdmin` cannot be set through auth endpoints.
- 2FA (TOTP) — FUTURE, recommended for platform admins first.
- Mobile (FUTURE, TD-006): Better Auth bearer/JWT plugin or Expo plugin; tokens stored in secure OS storage; short-lived access + refresh rotation.

## 2. Authorization

Order of checks for every protected use case (implemented once in an `authorize()` helper of the `organizations` contract):

1. Authenticated identity (session valid, user not banned).
2. Active organization present and membership `ACTIVE`; organization not `SUSPENDED`.
3. Required organization kind (`PROVIDER`/`AGENCY`, ADR-0012).
4. Required permission (`resource:action`) from the member's role(s).
5. Resource ownership: target belongs to the active organization, **or** for an agency the booking was made by that agency
   (`agency_organization_id`).
6. Cross-organization actions (agency reading a provider's offers/availability or booking): the target provider must be `ACTIVE`
   (share-locked inside the booking transaction); there are no partnerships (ADR-0012, owner decision 2026-12-09).

- Never trust client-supplied organization IDs, roles or permissions.
- Platform admin actions are separate endpoints (`/api/v1/admin/*`), require the user-level admin flag (others get 404) and are always
  audited with actor type `PLATFORM_ADMIN` on the target organization — reads of tenant data included (organization list and
  detail, FR-ADM-04). Platform admins are not members of the tenants they manage.
- Tenant booking and guest data are visible to platform admins only under a **support access** (ADR-0013): reason
  required, 30–120 minutes, read-only (`booking:read`), every read audited with the access id, visible to the tenant's
  owners and managers. No impersonation.
- Platform admins can **block** an account (`user.disabled_at`): its sessions end at once and new sign-ins are refused
  (`ACCOUNT_DISABLED`, only after a correct password). Platform admin accounts are managed through the CLI only.
- Enumeration safety: invisible resources return 404.

## 3. Tenant Isolation (multi-tenancy risks)

| Risk | Mitigation |
|---|---|
| Missing `organization_id` filter in a query (IDOR) | Repository functions require `RequestContext`; Prisma extension asserts tenant filter in tests; tenant-isolation API test suite for every endpoint. |
| Agency sees other agencies' bookings | Agency queries filter by `agency_organization_id = ctx.organizationId`; other IDs → 404; tests (`agency-bookings.int.test.ts`). |
| Agency sees guest data of the provider's direct bookings | Availability endpoints return counts only; agencies see only activities on sale and a reduced activity view (no internal times, resources or manual prices). |
| Cache key collision across tenants | All tenant keys include `organizationId`; no shared caching of user-specific responses. |
| Realtime channel leakage | Tenant events only on private Pubb channels: `private-org-{id}` (signed only for the user's active organization) and `private-availability-{providerId}` (the provider's staff or any agency, provider active; ADR-0012); `/api/realtime/auth` checks session, same origin and the channel before signing; payloads carry IDs only (no guest data, prices or capacity); `PUBB_APP_SECRET` server-only; tests in `notifications.int.test.ts`. |
| Notification emails leaking guest data | Booking emails (S9) carry the booking number, activity, time, amount and total only — no guest name, phone or pickup; recipients are verified members of the other party with `booking:update`; the actor is not mailed. |
| Third-party processing (Pubb, Inkspect model provider) | Pubb receives only IDs/event names; Inkspect sends source code (not customer data) to the configured model provider — confirm provider/region (TD-031). |
| Background job acting on wrong tenant | Jobs carry `organizationId` from the outbox row, re-read state with tenant filter. |
| Admin overreach | Audited support access (Q-13). |
| Logs leaking data | Structured logger with redaction (phone, email, names, tokens, cookies). |

## 4. Input, Output and Web Security

- Validation of all input with schemas; reject unknown fields; size limits on bodies and strings: `/api/v1` JSON bodies
  ≤ 64 KiB and `/api/auth` bodies ≤ 16 KiB, checked while reading (413 `PAYLOAD_TOO_LARGE`, SPR-013-T006); user names
  set through Better Auth `/update-user` 1–120 characters.
- SQL injection: Prisma queries; raw SQL only via `Prisma.sql` parameter binding. `$queryRawUnsafe`/`$executeRawUnsafe` forbidden (lint rule).
- XSS: React escaping; no `dangerouslySetInnerHTML` with user content; strict Content-Security-Policy (nonces for Next.js scripts).
- CSRF: Better Auth origin checks for auth routes; cookie `SameSite=Lax`; state-changing `/api/v1` requests from browsers must pass an Origin/`Sec-Fetch-Site` check; Server Actions rely on Next.js built-in origin check.
- Security headers (implemented in SPR-013-T006, `src/config/security-headers.ts` via `next.config.ts`): CSP
  (`default-src 'self'`, Pubb socket in `connect-src`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`,
  `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS in production. Scripts
  still allow `'unsafe-inline'` (Next.js inline bootstrap); a nonce-based policy is open (review R-03).
- CORS: same-origin only in MVP.
- File uploads: none in MVP (logos later with type/size checks and object storage).
- Rate limiting (Redis): auth endpoints implemented (see §1). Booking writes per user/org and general API per IP follow with those endpoints. If Redis is down: auth endpoints keep limiting in-process (implemented), other endpoints fail open with logging.

- Push notifications (ADR-0017, SPR-015-T006): the text names the booking by its number only (no guest, activity,
  organization or reason), because the Expo push service may see contents; `data` carries only `bookingId`, and the
  app loads the booking from the API with its own session. Phones are registered per session
  (`POST /api/v1/me/devices`, same origin checks as other writes) and dropped with the session. Push errors are logged
  with the error class only (SDK errors can echo tokens). `EXPO_ACCESS_TOKEN` (optional) is a server-only secret.

## 5. Secrets and Configuration

- Secrets only via environment variables / Docker secrets; `.env` files never committed; `.env.example` documents variables without values.
- Separate secrets per environment; `BETTER_AUTH_SECRET` ≥ 32 bytes random.
- Database role for the app has no superuser rights; separate migration role (TD-013).
- Dependency scanning: GitHub Dependabot + `pnpm audit` in CI; lockfile committed; pin Docker base images by digest in production.

## 6. Audit Logging

Audited: sign-in failures (aggregated), membership/role changes, partnership changes, capacity/resource changes, booking create/modify/cancel/state changes,
price changes, platform admin actions, support access. Fields: see DATABASE_DESIGN.md `audit_log`. Retention: 2 years [PENDING legal confirmation].

## 7. Privacy — KVKK and GDPR

Personal data processed: employee users (name, email, phone), guests (name, phone, optionally email, nationality, age, passport for some activities, hotel/room).

| Topic | Proposal | Status |
|---|---|---|
| Roles | Operator and partner organizations are data controllers for guest data; Aktiverno acts as data processor. | PENDING legal review |
| Data minimization | Only lead guest name + phone required; other fields configurable per activity and optional. | PROPOSED |
| Special categories | Health data (e.g. weight, medical conditions for balloon/rafting) **not collected** in MVP. | PROPOSED |
| Retention | Guest personal data anonymized N months after the activity date (N configurable, default 24). | PENDING Q / legal |
| Data subject rights | Export and anonymization of a guest's data on operator request; user account deletion. | PROPOSED |
| Hosting / transfer | KVKK cross-border transfer rules: production data hosting location must be decided (Turkey vs EU). | PENDING TD-014 |
| VERBİS | Aktiverno's own registration obligation to be assessed by legal counsel. | PENDING |
| Agreements | DPA (veri işleme sözleşmesi) between Aktiverno and customer organizations; privacy notice (aydınlatma metni); cookie consent (only essential cookies in MVP). | PENDING |
| Breach notification | Incident procedure: KVKK board notification within 72 hours. | PROPOSED |

## 8. Open Security Questions

- Hosting location and provider (KVKK transfer) — TD-014.
- Legal retention periods for booking/financial records (Turkish Commercial Code / tax law may require years of retention for financial data).
- ~~Whether platform admins may impersonate users for support~~ → no impersonation; read-only, time-limited, audited support access (ADR-0013).
- Penetration test before production launch (recommended).

## Reviews

- 2026-12 (SPR-013-T006): `docs/security/SECURITY_REVIEW_2026-12.md` — findings, fixes and open decisions.
