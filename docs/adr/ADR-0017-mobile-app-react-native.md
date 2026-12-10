# ADR-0017: Mobile App with React Native, Expo and HeroUI Native

## Status
Accepted (2026-12-10). Owner: "React Native olsun", "HeroUI tercih edelim; web tarafındaki tasarım ile uyumlu olmasına
özen göster". Production launch (S14) stays on hold; the mobile app is planned as S15 (see ROADMAP).

## Context
Provider staff work in the field, provider managers approve agency requests on the move, and agency sales staff book
for guests from wherever they are. The web app works on phones but cannot send push notifications and is not in the
app stores. The owner asked for a native mobile app for these three user groups (no guest app):

- first release: today's bookings (list, detail, completed/no-show), creating bookings (start time with free
  vehicles, vehicles and people, staff price), approving or rejecting agency requests and change requests, push
  notifications;
- an internet connection is required (no offline mode): capacity is checked by the server at the moment of booking.

The backend is already API-first (REST + OpenAPI, ADR-0004); all business rules run on the server.

## Decision
- **React Native with Expo** (managed workflow, Expo Router, development builds; EAS Build for store builds).
  Same language (TypeScript) and React model as the web app. Flutter (Dart, no shared code) and a PWA (no store
  presence, limited iOS push) were rejected.
- **UI kit: HeroUI Native** (MIT; stable since v1.0.0, March 2026), styled with **Uniwind** (Tailwind CSS v4, Expo
  only), i.e. the same Tailwind version and class-name model as the web app. Compared with gluestack-ui,
  React Native Reusables, Tamagui, React Native Paper and Expo UI (comparison in the owner conversation of
  2026-12-10): ready components for every first-release screen (lists, forms, select, bottom sheet, toast), Tailwind v4,
  free. NativewindUI is excluded (paid, proprietary). HeroUI Pro is not used. `@expo/ui` may complement it for native
  date/time pickers if HeroUI Native's do not fit.
- **The mobile app follows the web design (Untitled UI)**: HeroUI Native's theme variables are set to the web's
  Untitled UI token values (colors light and dark, Inter, radii, shadows). The mapping is in
  `docs/UI_GUIDELINES.md` §5 and is the only place colors are defined for mobile; screens use semantic classes, never
  raw colors. A unit test compares the mobile theme with `src/ui/styles/theme.css` so the two cannot drift.
  Untitled UI React itself stays web only (it is built on HTML/React Aria and cannot run in React Native).
- **Code location**: `mobile/` in this repository (own `package.json`, pnpm workspace). The app talks only to
  `/api/v1`; request/response types are generated from the OpenAPI document. No server code is imported into the app,
  and the server never imports from `mobile/`.
- **Authentication**: Better Auth with its Expo plugin (`@better-auth/expo` on the server, client plugin in the app);
  the session is stored with `expo-secure-store`. Same email/password accounts, memberships, active organization and
  permission checks as the web (AGENTS.md §7); no new auth path.
- **Push notifications**: Expo push service through `expo-server-sdk-node`, sent by the worker from the existing outbox
  events (the same events as the booking emails). New table for device push tokens (per user and device, removed on
  sign-out or when Expo reports the token invalid). **No personal data in notifications** (no guest name or phone):
  e.g. "Yeni talep #1042"; the app loads the details after sign-in. Push is a hint, never the source of truth.
- **Realtime**: Pubb support in React Native is not verified. Until it is, the app refetches when it comes to the
  foreground, on pull-to-refresh and when a push notification arrives (ADR-0010 still governs the web).
- **Routing by who signs in** (owner, 2026-12-10), from `GET /api/v1/me` exactly as on the web: the active
  organization's kind decides the tabs (provider: today's bookings, new booking, approvals with the permission;
  agency: providers and free times, requests, own bookings), permissions decide what is shown, the organization
  switcher changes the kind, and a user without membership sees the same "no organization" message. **Platform
  administration is not in the app**: a platform admin without a membership sees "Yönetim paneli web'de kullanılabilir"
  and a button that opens the web panel. Menus are convenience only; the API enforces every check.
- Language: Turkish only, like the web (ADR-0012); texts from a catalogue, error messages mapped from the API's
  problem `reason` codes as on the web.

## Verification before building screens (M0 spike)
1. Uniwind and HeroUI Native licences and peer dependencies for the current Expo SDK; no paid tier needed.
2. Licence of the Untitled UI free icons for use in the app (`react-native-svg`), otherwise an MIT icon set with the
   closest look.
3. Better Auth Expo sign-in against the dev server on a real device.
4. Pubb `@pubb/sdk` in React Native (works / does not work → refetch fallback stays).
5. A spike screen (today's bookings + the booking form) next to the web screens, on: a current iPhone, an older iPhone
   (lowest supported iOS), a mid-range Samsung and a cheap/older Android; check sign-in, scrolling, keyboard in forms,
   time selection, bottom sheet, push.
Results are recorded in this ADR (Consequences) and TECHNOLOGY_DECISIONS.md (TD-034) before M1 starts.

## Consequences
- New approved technologies (mobile only): React Native, Expo (+ EAS Build), HeroUI Native, Uniwind,
  `@better-auth/expo`, `expo-secure-store`, `expo-notifications`, `expo-server-sdk-node`. Versions are pinned when
  added (TD-034).
- The server gains: the Better Auth Expo plugin and trusted app origins, the device-token table and endpoints
  (`POST/DELETE /api/v1/me/devices`), and a push handler in the worker.
- Store accounts (Apple Developer, Google Play) are paid and opened by the owner. Store testing (TestFlight, Play
  internal testing) needs a public API, i.e. the S14 server; until then development builds use the local server or a
  temporary tunnel.
- Two design systems now exist (Untitled UI on the web, HeroUI Native on mobile), held together by one set of design
  tokens. Design changes are made to the web tokens first and the mobile theme follows (the test enforces it).
