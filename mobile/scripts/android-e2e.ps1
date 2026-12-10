<#
.SYNOPSIS
  Builds the Aktiverno app (debug APK), installs it on an Android emulator and runs the Maestro flows (SPR-015).

.DESCRIPTION
  Every step writes to mobile\e2e-results\<timestamp>\ (summary.md, step logs, logcat, screenshots, Maestro report),
  so the results can be read afterwards. The app id is com.aktiverno.app (not any other project's package).

  Needs: Android SDK (emulator, platform-tools), a JDK for Gradle (Android Studio's JBR is used when JAVA_HOME is not
  set), Node + pnpm, the web server on port 3030 (`pnpm dev` in the repository root) and optionally Maestro.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File mobile\scripts\android-e2e.ps1
#>
param(
  [string]$Avd = 'ArabamPlus_E2E_API35',
  [string]$Device = 'emulator-5554',
  [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
  [int]$ApiPort = 3030,
  [int]$MetroPort = 8081,
  [switch]$SkipBuild
)

# 'Continue': native tools write progress to stderr, which Windows PowerShell would otherwise turn into errors.
# Every step checks its own exit code instead.
$ErrorActionPreference = 'Continue'
$AppId = 'com.aktiverno.app'
$MobileDir = Split-Path -Parent $PSScriptRoot
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Out = Join-Path $MobileDir "e2e-results\$Stamp"
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$Summary = Join-Path $Out 'summary.md'
$Adb = Join-Path $Sdk 'platform-tools\adb.exe'
$Emulator = Join-Path $Sdk 'emulator\emulator.exe'
$script:Failed = $false

function Write-Step([string]$Name, [string]$Status, [string]$Detail = '') {
  $line = "| $Name | $Status | $Detail |"
  Add-Content -Path $Summary -Value $line -Encoding utf8
  $color = if ($Status -eq 'OK') { 'Green' } elseif ($Status -eq 'SKIPPED') { 'Yellow' } else { 'Red' }
  Write-Host "[$Status] $Name $Detail" -ForegroundColor $color
  if ($Status -eq 'FAILED') { $script:Failed = $true }
}

function Invoke-Logged([string]$Name, [string]$File, [string[]]$Arguments, [string]$WorkDir = $MobileDir) {
  $log = Join-Path $Out "$Name.log"
  Push-Location $WorkDir
  try {
    & $File @Arguments *>&1 | Tee-Object -FilePath $log | Out-Host
    return $LASTEXITCODE
  } finally { Pop-Location }
}

function Adb([string[]]$Arguments) { & $Adb -s $Device @Arguments }

Set-Content -Path $Summary -Encoding utf8 -Value @"
# Android E2E run $Stamp

AVD ``$Avd`` - device ``$Device`` - app ``$AppId`` - API ``http://127.0.0.1:$ApiPort`` (adb reverse)

| Step | Result | Detail |
|---|---|---|
"@

try {
  # 0. Tools
  foreach ($tool in @($Adb, $Emulator)) {
    if (-not (Test-Path $tool)) { Write-Step 'tools' 'FAILED' "missing $tool"; throw "missing $tool" }
  }
  if (-not $env:JAVA_HOME) {
    $jbr = 'C:\Program Files\Android\Android Studio\jbr'
    if (Test-Path $jbr) { $env:JAVA_HOME = $jbr }
  }
  $env:ANDROID_HOME = $Sdk
  $env:ANDROID_SDK_ROOT = $Sdk
  $env:Path = "$Sdk\platform-tools;$Sdk\emulator;$env:Path"
  Write-Step 'tools' 'OK' "JAVA_HOME=$env:JAVA_HOME"

  # 1-3. Emulator up and booted (adb restarted once if the device is offline)
  & $Adb start-server | Out-Null
  $state = "$(& $Adb -s $Device get-state 2>$null)".Trim()
  if ($state -ne 'device') {
    if ($state -eq 'offline') {
      & $Adb kill-server | Out-Null; & $Adb start-server | Out-Null
      $state = "$(& $Adb -s $Device get-state 2>$null)".Trim()
    }
    if ($state -ne 'device') {
      Start-Process -FilePath $Emulator -ArgumentList @('-avd', $Avd, '-no-snapshot', '-no-audio', '-no-boot-anim', '-gpu', 'swiftshader_indirect') -RedirectStandardOutput (Join-Path $Out 'emulator.log') -RedirectStandardError (Join-Path $Out 'emulator.err.log')
      Write-Host "Started emulator $Avd"
    }
  }
  & $Adb -s $Device wait-for-device
  $deadline = (Get-Date).AddMinutes(6)
  while ("$(Adb @('shell', 'getprop', 'sys.boot_completed'))".Trim() -ne '1') {
    if ((Get-Date) -gt $deadline) { Write-Step 'emulator boot' 'FAILED' 'sys.boot_completed != 1 after 6 min'; throw 'boot timeout' }
    Start-Sleep -Seconds 3
  }
  & $Adb devices -l *>&1 | Tee-Object -FilePath (Join-Path $Out 'adb-devices.log') | Out-Host
  Write-Step 'emulator boot' 'OK' $Device

  # Backend reachable on the computer (the app reaches it through adb reverse)
  try {
    $live = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -Uri "http://127.0.0.1:$ApiPort/api/health/live"
    Write-Step 'backend' 'OK' "health/live $($live.StatusCode)"
  } catch {
    Write-Step 'backend' 'FAILED' "http://127.0.0.1:$ApiPort/api/health/live unreachable - run 'pnpm dev' in the repository root"
    throw 'backend down'
  }

  # 6. Port forwarding: API and Metro on the computer's localhost
  Adb @('reverse', "tcp:$ApiPort", "tcp:$ApiPort") | Out-Null
  Adb @('reverse', "tcp:$MetroPort", "tcp:$MetroPort") | Out-Null
  Adb @('reverse', '--list') *>&1 | Tee-Object -FilePath (Join-Path $Out 'adb-reverse.log') | Out-Host
  Write-Step 'adb reverse' 'OK' "tcp:$ApiPort, tcp:$MetroPort"

  # 7. API address for the app (with adb reverse)
  $env:EXPO_PUBLIC_API_URL = "http://127.0.0.1:$ApiPort"
  $env:EXPO_NO_TELEMETRY = '1'
  $env:CI = '1' # Expo CLI without interactive prompts

  # 4. Debug APK: native project generated by Expo (android/ is git-ignored), built with Gradle
  $apk = Join-Path $MobileDir 'android\app\build\outputs\apk\debug\app-debug.apk'
  if (-not $SkipBuild) {
    if ((Invoke-Logged 'pnpm-install' 'pnpm' @('install', '--frozen-lockfile')) -ne 0) { Write-Step 'pnpm install' 'FAILED' 'see pnpm-install.log'; throw 'install' }
    if ((Invoke-Logged 'prebuild' 'npx' @('expo', 'prebuild', '--platform', 'android', '--no-install')) -ne 0) { Write-Step 'expo prebuild' 'FAILED' 'see prebuild.log'; throw 'prebuild' }

    # Windows limits paths to 260 characters and the native (C++) builds nest the project path twice, so Gradle runs
    # from a short drive letter mapped to the repository (subst, removed again at the end).
    $repoRoot = Split-Path -Parent $MobileDir
    foreach ($letter in @('Z', 'Y', 'X', 'W', 'V', 'U')) {
      if (-not (Test-Path "${letter}:\")) { $script:SubstDrive = "${letter}:"; break }
    }
    if (-not $script:SubstDrive) { Write-Step 'short path' 'FAILED' 'no free drive letter for subst'; throw 'subst' }
    & subst.exe $script:SubstDrive $repoRoot
    if ($LASTEXITCODE -ne 0) { Write-Step 'short path' 'FAILED' "subst $($script:SubstDrive) failed"; throw 'subst' }
    $buildMobile = "$($script:SubstDrive)\mobile"
    # Native build caches from a run under the long path keep the old paths: remove them (they are rebuilt).
    Get-ChildItem -Directory -Force -ErrorAction SilentlyContinue -Path @(
      "$MobileDir\android\app\.cxx",
      "$MobileDir\node_modules\*\android\.cxx",
      "$MobileDir\node_modules\@*\*\android\.cxx"
    ) | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Write-Step 'short path' 'OK' "$($script:SubstDrive) -> $repoRoot"

    # Only the emulator's CPU type (x86_64 on a PC emulator): a fraction of the native build time.
    $abi = "$(Adb @('shell', 'getprop', 'ro.product.cpu.abi'))".Trim()
    $gradle = Join-Path $buildMobile 'android\gradlew.bat'
    $gradleArgs = @('assembleDebug', '--console=plain', "-PreactNativeArchitectures=$abi")
    if ((Invoke-Logged 'gradle-assembleDebug' $gradle $gradleArgs (Join-Path $buildMobile 'android')) -ne 0) { Write-Step 'gradle assembleDebug' 'FAILED' "abi $abi, see gradle-assembleDebug.log"; throw 'gradle' }
  }
  if (-not (Test-Path $apk)) { Write-Step 'apk' 'FAILED' "not found: $apk"; throw 'apk' }
  Write-Step 'build apk' 'OK' $apk

  if ((Invoke-Logged 'adb-install' $Adb @('-s', $Device, 'install', '-r', $apk)) -ne 0) { Write-Step 'adb install' 'FAILED' 'see adb-install.log'; throw 'install apk' }
  Write-Step 'adb install' 'OK' $AppId

  # Metro serves the JavaScript to the debug build
  $metro = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "npx expo start --port $MetroPort > `"$Out\metro.log`" 2>&1") -WorkingDirectory $MobileDir -PassThru -WindowStyle Minimized
  $deadline = (Get-Date).AddMinutes(3)
  while ($true) {
    try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$MetroPort/status").Content -match 'running') { break } } catch {}
    if ((Get-Date) -gt $deadline) { Write-Step 'metro' 'FAILED' 'see metro.log'; throw 'metro' }
    Start-Sleep -Seconds 2
  }
  Write-Step 'metro' 'OK' "port $MetroPort"

  # 5. Start the app, give it time to load the bundle, capture the screen
  Adb @('logcat', '-c') | Out-Null
  Adb @('shell', 'monkey', '-p', $AppId, '-c', 'android.intent.category.LAUNCHER', '1') *>&1 | Out-File (Join-Path $Out 'monkey.log')
  Start-Sleep -Seconds 25
  $appPid = "$(Adb @('shell', 'pidof', $AppId))".Trim()
  # Binary output through a PowerShell pipe is corrupted: capture on the device, then pull.
  Adb @('shell', 'screencap', '-p', '/sdcard/aktiverno-launch.png') | Out-Null
  Adb @('pull', '/sdcard/aktiverno-launch.png', (Join-Path $Out 'launch.png')) | Out-Null
  if ($appPid) { Write-Step 'app launch' 'OK' "pid $appPid, screenshot launch.png" } else { Write-Step 'app launch' 'FAILED' 'process not running, see logcat.txt' }

  # 8. Maestro flows (smoke/login first; order in .maestro/config.yaml)
  $maestro = Get-Command maestro -ErrorAction SilentlyContinue
  if ($maestro) {
    $flows = Join-Path $MobileDir '.maestro'
    $code = Invoke-Logged 'maestro' 'maestro' @('--device', $Device, 'test', $flows, '--format', 'junit', '--output', (Join-Path $Out 'maestro-report.xml'), '--test-output-dir', (Join-Path $Out 'maestro'))
    if ($code -eq 0) { Write-Step 'maestro' 'OK' 'all flows passed (maestro-report.xml)' } else { Write-Step 'maestro' 'FAILED' "exit $code, see maestro.log and maestro\" }
  } else {
    Write-Step 'maestro' 'SKIPPED' 'maestro not on PATH'
  }
} catch {
  Add-Content -Path $Summary -Value "`nStopped: $($_.Exception.Message)" -Encoding utf8
  $script:Failed = $true
} finally {
  if (Test-Path $Adb) {
    & $Adb -s $Device logcat -d -v time *>&1 | Out-File (Join-Path $Out 'logcat.txt') -Encoding utf8
    & $Adb -s $Device logcat -d -v time -s ReactNativeJS:V ReactNative:V AndroidRuntime:E *>&1 | Out-File (Join-Path $Out 'logcat-react.txt') -Encoding utf8
  }
  if ($metro -and -not $metro.HasExited) { & taskkill /PID $metro.Id /T /F | Out-Null }
  if ($script:SubstDrive) { & subst.exe $script:SubstDrive /D | Out-Null }
  $result = if ($script:Failed) { 'FAILED' } else { 'PASSED' }
  Add-Content -Path $Summary -Value "`nResult: **$result**" -Encoding utf8
  Write-Host "`nResult: $result - logs in $Out"
}
