# Aktiverno mobile app

React Native + Expo app for provider staff, provider managers and agency sales (ADR-0017). UI: HeroUI Native +
Uniwind, themed with the web's Untitled UI tokens (`docs/UI_GUIDELINES.md` §5). Turkish only.

This folder is its own project (own `package.json` and `pnpm-lock.yaml`); the web's tooling ignores it.

## Run on a phone (Expo Go) during development

1. Start the web server as usual in the repository root (`docker compose up -d`, `pnpm dev`). The phone calls it on
   port 3030 of this computer; allow Node.js through the firewall on private networks if the system asks.
2. In this folder: `pnpm install` once, then `pnpm start`. After pulling new screens, start with a clean cache
   (`pnpm start -c`): Metro caches the compiled styles by `src/global.css`, so new class names stay unstyled otherwise.
3. iPhone: scan the QR code with the camera (Expo Go installed, same Wi-Fi as the computer).
   Android emulator: press `a` in the terminal (Android Studio emulator running, Expo Go is installed automatically).
4. Optional: `pnpm db:seed:demo` in the repository root adds sample bookings in every state (past, today, upcoming,
   agency requests and change requests, cancellations), extra activities, a unit-tracked pool and unavailability
   windows to the seeded organizations. It runs once per database.
5. Sign in with a seeded account (`pnpm db:seed`, password = email), e.g. `organizasyon@aktiverno.test` (provider)
   or `acente@aktiverno.test` (agency).

Expo Go shows its own floating developer-tools button (gear) on top of the app; it is not part of Aktiverno and is
not in store builds.

The API address is the computer that runs `expo start`, port 3030. Set `EXPO_PUBLIC_API_URL` to use another server.

## Checks

```text
pnpm typecheck   # TypeScript
pnpm export      # bundle for iOS and Android (as CI does)
```

The theme test runs with the web's unit tests (`pnpm test` in the root): `src/ui/styles/mobile-theme.test.ts`.

Run `pnpm mobile:api` at the repository root after changing a mobile endpoint's OpenAPI response. CI checks the committed types with `pnpm mobile:api --check`. Screens import the active catalogue from `src/i18n/index.ts`. Turkish is the current locale.

Workspace tabs use the active membership and effective permissions from `/me`. Bookings opens first. Provider staff with creation or approval access get the respective tabs. Agencies can access their requests and browse organizations with availability access. New booking opens the provider form. The organization directory opens the agency request flow. Provider approvals handle agency bookings and changes. The agency request-list screen is reserved for a subsequent milestone.

## Provider decisions

The Approvals tab lists pending agency bookings and changes within the booking horizon. Staff can compare the requested time and quantities, approve with a total in TRY, or reject with a reason. For a change with an existing unit rate, an empty price keeps the existing pricing rules. Approval requires `booking:update`; rejection requires `booking:cancel`. Decisions send the booking version shown in the editor. Pull, focus and foreground refresh the queue.

The opt-in Maestro flow `.maestro/approvals/provider-decisions.yaml` operates on four disposable bookings in the seeded provider organization. Supply `CONFIRM_BOOKING`, `REJECT_BOOKING`, `APPROVE_CHANGE` and `REJECT_CHANGE` with their display numbers plus the usual `APP_ID` and `APP_URL`. The first two bookings must be pending; the other two must be confirmed with a pending change.

## Create a booking or agency request

Choose an activity, day and available start time. Provider staff enter vehicle and guest counts, guest contact details and a total price in TRY. Agencies start in the organization directory and submit a price-free request. Availability is checked again by the existing API on save. A retry after losing the response resends the original payload and key. To exercise both writes on Android against the seeded sample organizations, pass `-CreateBookings` to the E2E runner with a disposable database and free capacity on tomorrow’s first balloon flight.

## Today’s bookings

Tap a booking to see the guest, contact, activity, time, participant and vehicle counts, price and related organization. The list follows the API cursor through the Istanbul day. Both list and detail refresh on focus, pull and foreground. After the start of a confirmed booking, provider staff with `booking:complete` can confirm completion or a no-show. The API authorizes the write and rechecks the booking state under its existing lock. Agencies read their own bookings.

## Android emulator end-to-end run

```text
powershell -ExecutionPolicy Bypass -File mobile\scripts\android-e2e.ps1
```

To exercise both outcome writes, pass `-CompleteBookingNumber <number> -NoShowBookingNumber <number>` for two disposable confirmed bookings that started today at the seeded provider. The first must belong to the seeded agency. These options change the bookings to their corresponding final status. Use fresh fixtures for each run.

In VS Code: Terminal → Run Task → "Android E2E (mobile)". The script starts the AVD if needed (`-Avd`, `-Device`, `-Sdk`;
defaults `ArabamPlus_E2E_API35`, `emulator-5554`, `%LOCALAPPDATA%\Android\Sdk`) and checks the web server on port
3030. It forwards ports 3030 and 8081 with `adb reverse`, starts or reuses Metro, asks that Metro server to install
the matching Expo Go when it is missing, opens the app (`exp://127.0.0.1:8081`) and runs the Maestro flows in
`.maestro/`. Maestro may be on `PATH` or at `%USERPROFILE%\.maestro\bin\maestro.bat`. Nothing native is compiled.
Everything is written to `mobile/e2e-results/<timestamp>/` (`summary.md`, step logs, `logcat*.txt`, screenshots,
Maestro report). The script exits non-zero when a setup step or Maestro flow fails.

`-Mode apk` builds a debug APK of our own instead (`com.aktiverno.app`, needed later for push notifications). On
Windows that needs a one-time setup, because the native builds exceed the 260-character path limit
(docs.expo.dev/troubleshooting/windows-long-paths): `LongPathsEnabled=1` and CMake 3.31.6 in Android Studio. The APK is
built in a copy under `C:\akt` (`-BuildRoot`); `-SkipBuild` reuses the last APK.

Sign-in accounts for the flows come from `AKTIVERNO_E2E_<PROVIDER|AGENCY|ADMIN>_EMAIL` / `_PASSWORD`; unset ones use the
local development seed (`pnpm db:seed`, development only). The flows contain no credentials.

## Push notifications (SPR-015-T006)

Expo Go has no push. A phone receives pushes only in our own build, after a one-time setup by the project owner:
`npx eas init` in this folder (adds the EAS project id to `app.json`), Firebase Cloud Messaging V1 credentials for
Android and an APNs key for iOS uploaded to EAS, then a development build. The app registers the phone after sign-in
(`POST /api/v1/me/devices`) and removes it on sign-out; tapping a notification opens the booking.
