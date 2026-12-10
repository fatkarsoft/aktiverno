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
- **UI kit: HeroUI Native** (Apache-2.0 on npm; stable since v1.0.0, March 2026), styled with **Uniwind** (Tailwind CSS v4, Expo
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
- **Code location**: `mobile/` in this repository as its own project (own `package.json` and `pnpm-lock.yaml`, not a
  pnpm workspace: the web's install, Docker image and checks stay unchanged; root tooling ignores `mobile/`). The app talks only to
  `/api/v1`; request/response types are generated from the OpenAPI document. No server code is imported into the app,
  and the server never imports from `mobile/`.
- **Authentication**: Better Auth with its Expo plugin (`@better-auth/expo` on the server, client plugin in the app);
  the session is stored with `expo-secure-store`. Same email/password accounts, memberships, active organization and
  permission checks as the web (AGENTS.md §7); no new auth path.
- **Push notifications**: Expo push service through `expo-server-sdk-node`, sent by the worker from the existing outbox
  events (the same events as the booking emails). New table for device push tokens (per user and device, removed on
  sign-out or when Expo reports the token invalid). **No personal data in notifications** (no guest name or phone):
  e.g. "Yeni talep #1042"; the app loads the details after sign-in. Push is a hint, never the source of truth.
- **Realtime**: `@pubb/sdk` 0.3.0 was verified in Expo Go on Hermes during M0: it connected to Pubb and subscribed to
  the public `notifications` channel. Realtime remains a hint rather than a source of truth, so the app still refetches
  when it comes to the foreground, on pull-to-refresh and when a push notification arrives (ADR-0010 governs both
  clients).
- **Routing by who signs in** (owner, 2026-12-10), from `GET /api/v1/me` exactly as on the web: the active
  organization's kind decides the tabs (provider: today's bookings, new booking, approvals with the permission;
  agency: providers and free times, requests, own bookings), permissions decide what is shown, and a user without membership sees the same "no organization" message. A user
  belongs to one organization (ADR-0012), so the app has no organization switcher. **Platform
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

## M0 spike results (SPR-015-T001, 2026-12-10)
- Versions: Expo SDK 58.1 (React Native 0.88.2, React 19.3.0, Expo Router 58), HeroUI Native 1.1.2 (Apache-2.0),
  Uniwind 1.14.1 (MIT; the free package is enough, no Pro tier used), Tailwind CSS 4.3.5 (same as the web),
  `better-auth` / `@better-auth/expo` 1.7.30 (same as the server), `@expo-google-fonts/inter` (MIT + OFL).
- `@untitledui/icons` is MIT but renders DOM `<svg>`; the app needs React Native versions (react-native-svg) — decided
  in M1.
- Runs in Expo Go: BottomSheet's `@lodev09/react-native-true-sheet` is optional and not installed; HeroUI loads it only
  when present. Push (M5) needs a development build.
- Theme: `mobile/src/global.css` holds the web token values; `src/ui/styles/mobile-theme.test.ts` (web unit tests)
  compares all 21 colors in light and dark with `src/ui/styles/theme.css` and fails on any difference.
- Server: Better Auth Expo plugin, trusted origins `aktiverno://` (+ `exp://` outside production), `/api/v1` writes
  accept `expo-origin` (SECURITY.md §1); `tests/integration/mobile-auth.int.test.ts`.
- Device authentication: the owner verified sign-in and sign-out on an iPhone with Expo Go. The Android API 35 AVD
  then passed all five Maestro flows with Expo Go 58.0.6: smoke/sign-in, wrong password, agency session persistence and
  sign-out, provider bookings and sign-out, and the platform-admin web-only route. The final report is
  `mobile/e2e-results/20261210-190417/maestro-report.xml` (5/5, 0 failures); the directory is local and git-ignored.
- The Android runner now installs the matching Expo Go through a reused Metro server when necessary, discovers a
  user-local Maestro installation, opens the experience without accidentally toggling Expo Go's development menu,
  and returns a non-zero exit code when any step fails. Expo Go's floating development control can cover part of the
  sign-out button; the flow taps an unobstructed part of the same control. This overlay is not present in app builds.
- Visual comparison on the emulator confirmed the purple primary action, semantic field/card borders, warning booking
  status, and Inter font against `docs/UI_GUIDELINES.md` §5. Screens use semantic theme classes; the 21-token light and
  dark comparison remains enforced by `src/ui/styles/mobile-theme.test.ts`.
- Pubb probe: `@pubb/sdk` 0.3.0 connected under Expo Go/Hermes and subscribed to the public `notifications` channel
  (`state=connecting` → `connected`, `subscribed socket=yes`). The probe dependency and code were removed after the
  test; the local evidence is `mobile/e2e-results/20261210-191259-pubb-probe/logcat-react.txt`.
- The broader physical-device matrix in the original M0 checklist (older iPhone, Samsung and lower-end Android), form
  controls and push cannot be exercised by the current read-only spike screens. They remain release-device checks for
  the corresponding screen and push milestones; SPR-015-T001's owner-iPhone plus Android-emulator acceptance scope is
  complete.

## Push implementation (SPR-015-T006, 2026-12-11)
- `push_device` rows belong to the session that registered them (`POST /api/v1/me/devices`), so sign-out, revocation and
  blocking stop pushes without extra code; `DELETE /api/v1/me/devices` is called by the app before signing out.
- The worker's booking-notification handler pushes to the same recipients as the emails (members with
  `booking:update` of the other party, not the actor), after the emails. Push is best effort: failures are logged and
  never fail or retry the event, so emails are not repeated. `DeviceNotRegistered` tokens are deleted.
- Text = the email subject (booking number only); `data.bookingId` opens the booking in the app.
- In the app, `expo-notifications` is loaded only outside Expo Go; registration happens once per session after `/me`.
- Owner setup before a phone receives anything: `npx eas init` (EAS project id), FCM V1 credentials for Android,
  APNs key for iOS (Apple Developer account), then a development build (`eas build --profile development` or a local
  build). Until then the app reports `no-project`/`expo-go` and does not register.
