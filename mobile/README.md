# Aktiverno mobile app

React Native + Expo app for provider staff, provider managers and agency sales (ADR-0017). UI: HeroUI Native +
Uniwind, themed with the web's Untitled UI tokens (`docs/UI_GUIDELINES.md` §5). Turkish only.

This folder is its own project (own `package.json` and `pnpm-lock.yaml`); the web's tooling ignores it.

## Run on a phone (Expo Go) during development

1. Start the web server as usual in the repository root (`docker compose up -d`, `pnpm dev`). The phone calls it on
   port 3030 of this computer; allow Node.js through the firewall on private networks if the system asks.
2. In this folder: `pnpm install` once, then `pnpm start`.
3. iPhone: scan the QR code with the camera (Expo Go installed, same Wi-Fi as the computer).
   Android emulator: press `a` in the terminal (Android Studio emulator running, Expo Go is installed automatically).
4. Sign in with a seeded account (`pnpm db:seed`, password = email), e.g. `organizasyon@aktiverno.test` (provider)
   or `acente@aktiverno.test` (agency).

The API address is the computer that runs `expo start`, port 3030. Set `EXPO_PUBLIC_API_URL` to use another server.

## Checks

```text
pnpm typecheck   # TypeScript
pnpm export      # bundle for iOS and Android (as CI does)
```

The theme test runs with the web's unit tests (`pnpm test` in the root): `src/ui/styles/mobile-theme.test.ts`.

## Android emulator end-to-end run

```text
powershell -ExecutionPolicy Bypass -File mobile\scripts\android-e2e.ps1
```

Starts the AVD if needed (`-Avd`, `-Device`, `-Sdk` parameters; defaults: `ArabamPlus_E2E_API35`, `emulator-5554`,
`%LOCALAPPDATA%\Android\Sdk`). Then it checks the web server on port 3030 and forwards ports 3030 and 8081 with
`adb reverse`. It builds the debug APK (`expo prebuild` + Gradle; `android/` is not committed), installs and starts
`com.aktiverno.app`, and runs the Maestro flows in `.maestro/` when Maestro is installed. Everything is written to
`mobile/e2e-results/<timestamp>/` (`summary.md`, step logs, `logcat*.txt`, screenshots, Maestro report).
`-SkipBuild` reuses the last APK. The APK is built in a copy of `mobile/` under `C:\akt` (`-BuildRoot`), because
Windows' 260-character path limit breaks the native builds under longer paths. One-time setup on Windows (docs.expo.dev/troubleshooting/windows-long-paths): `LongPathsEnabled=1` (administrator
PowerShell, then restart) and CMake 3.31.6 in Android Studio (SDK Tools, Show Package Details); the script passes
`-Pandroid.cmakeVersion=3.31.6` to Gradle. In VS Code the same run is the task
"Android E2E (mobile)" (Terminal → Run Task).
