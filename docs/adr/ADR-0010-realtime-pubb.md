# ADR-0010: Realtime Notifications with Pubb

## Status
Proposed (2026-12-07). Provider choice approved by the owner. Implemented in S9 (2026-12-09) as described below; the channel
model was adapted to ADR-0012 (no partnerships).

## Context
The brief named "Pub.io" for messaging/realtime. The owner clarified it is **Pubb** (https://pubb.io, https://github.com/pubbio).
Verified on 2026-12-07: hosted WebSocket service with an HTTP publish API; public, private and presence channels; private/presence
subscriptions are signed by our backend; JS SDK `@pubb/sdk` 0.3.0 (MIT, no runtime deps, Node ≥ 22, `@pubb/sdk/server` for publish and signing);
10 KiB payloads; publish supports `Idempotency-Key`. Pubb keeps **no history**, delivers **only to connected subscribers**, and
HTTP 202 is acceptance, not delivery. Data location and SLA are not published.

## Decision
- Pubb is used only for **"something changed — refetch"** notifications. PostgreSQL stays authoritative; the outbox (ADR-0005) is the reliable part.
- Publishing happens in the worker when dispatching outbox events, through a small `RealtimePublisher` port in `src/infrastructure/realtime`
  with a Pubb adapter and a no-op adapter (tests, missing config). Outbox event ID = Pubb idempotency key. Publish failure → outbox retry; never affects business transactions.
- Public channel `notifications` (owner decision 2026-12-07): permanent platform-wide announcement channel, event `message.sent`
  with `{ message }`. Published only from the server by platform admins (authenticated + audited); no sensitive or tenant data.
  Clients subscribe with the public app key; the UI shows announcements and connection status.
- Channels (S9, after ADR-0012 removed partnerships):
  - `private-org-{organizationId}` — members of that organization: `booking.changed` `{ bookingId }` (provider and, for agency
    bookings, the agency) and `availability.changed` `{ activityId }` (provider).
  - `private-availability-{providerId}` — the provider's staff and every agency (all agencies see all active providers):
    `availability.changed` `{ activityId }`.
  IDs only — no guest data, prices or capacity numbers.
- Events come from the outbox: booking actions write `booking.realtime` (every action) in their transaction; the worker publishes
  `booking.changed`, and `availability.changed` for actions that change held capacity, with idempotency keys
  `{outboxId}:booking` / `{outboxId}:availability`. The SDK's `trigger` has no idempotency key, so the adapter calls the HTTP API.
- Channel auth endpoint `POST /api/realtime/auth` (Route Handler): verify session (and same-origin), check the channel is one of the
  above for the user's active organization (the provider must be active), then `authenticatePrivateChannel` (SDK). 503 when
  realtime is not configured.
- Client: one connection per browser tab created in a client component effect (never during SSR). A channel is live only after
  `pubb:subscription_succeeded`. On an event → `router.refresh()` (server-rendered screens) and refetch of client-fetched
  availability (booking form); on reconnect → refresh once; while not live → polling every 60 s when the tab is visible.
  (TanStack Query is not needed for this.)
- Not yet implemented: the public `notifications` announcement channel (platform admins).
- Config: `PUBB_APP_ID`, `PUBB_APP_SECRET` (server only), `NEXT_PUBLIC_PUBB_APP_KEY`, `NEXT_PUBLIC_PUBB_WS_HOST`, `PUBB_API_HOST` (see `.env.example`).
  Separate Pubb app per environment. Dev app `aktiverno-dev`: App ID `de76d281-9cb4-4996-b6fe-fa15bbad8218`, public key in `.env.example`.
- Wire protocol (for reference; prefer the SDK): connect `wss://ws.pubb.io/socket?appKey=<key>&protocol=2`, send `{"action":"subscribe","channel":"…"}`,
  ack `pubb:subscription_succeeded`, errors `subscription_error` / `pubb:error`; application messages carry `data` as a JSON-encoded string.
  Publish: `POST https://api.pubb.io/api/apps/{APP_ID}/events`, `Authorization: Bearer <PUBB_APP_SECRET>`, body `{ channel, name, data }`, 202 = accepted.

## Alternatives
- Polling only: simplest, but more load and slower UX. Kept as fallback.
- Self-hosted WebSocket server / SSE from Next.js: more operations work; long-lived connections fit poorly in the web process.
- Using Pubb as event bus between modules: rejected (no persistence or delivery guarantee).

## Consequences
+ Live availability with almost no infrastructure; SDK is small and MIT.
− External dependency without published SLA/data location (TD-032); events can be missed → refetch-on-reconnect and polling are mandatory.
− SDK is young (0.x); pin the exact version and wrap it behind the adapter.
