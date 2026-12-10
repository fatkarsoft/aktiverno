<#
.SYNOPSIS
  Runs the Aktiverno app on an Android emulator and executes the Maestro flows (SPR-015).

.DESCRIPTION
  Every step writes to mobile\e2e-results\<timestamp>\ (summary.md, step logs, logcat, screenshots, Maestro report),
  so the results can be read afterwards. The app id is com.aktiverno.app (not any other project's package).

  Needs: Android SDK (emulator, platform-tools), Node + pnpm, the web server on port 3030 (`pnpm dev` in the repository
  root) and Maestro. APK mode also needs a JDK (Android Studio's JBR is used when JAVA_HOME is not set).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File mobile\scripts\android-e2e.ps1
#>
param(
  [string]$Avd = 'ArabamPlus_E2E_API35',
  [string]$Device = 'emulator-5554',
  [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
  [int]$ApiPort = 3030,
  [int]$MetroPort = 8081,
  # expo-go (default): the app runs in Expo Go, nothing is compiled. apk: a debug APK of our own (needs the long-path
  # setup below; only for native features such as push notifications).
  [ValidateSet('expo-go', 'apk')][string]$Mode = 'expo-go',
  [string]$BuildRoot = "$env:SystemDrive\akt",
  [string]$CmakeVersion = '3.31.6',
  # Optional disposable, already-started bookings from the local seed organizations.
  [ValidateRange(0,2147483647)][int]$CompleteBookingNumber = 0,
  [ValidateRange(0,2147483647)][int]$NoShowBookingNumber = 0,
  [switch]$CreateBookings,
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

AVD ``$Avd`` - device ``$Device`` - mode ``$Mode`` - API ``http://127.0.0.1:$ApiPort`` (adb reverse)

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

  if ($Mode -eq 'apk') {
    # 4. Debug APK: native project generated by Expo (android/ is git-ignored), built with Gradle
    # Windows limits paths to 260 characters and the native (C++) builds nest the project path twice, so the APK is built
    # in a copy of mobile\ under a short real path ($BuildRoot). A drive letter (subst) does not work: Node resolves it
    # back to the long path and Gradle then sees two roots. Sources are mirrored on every run; node_modules and the
    # generated android\ folder stay there between runs.
    # Even the short copy exceeds 260 characters in the codegen builds (gesture handler, safe area), so long paths have
    # to work: Windows LongPathsEnabled=1 plus CMake 3.31.6 from the Android SDK (its Ninja 1.12 supports long paths;
    # the default CMake 3.22.1 ships Ninja 1.10). See docs.expo.dev/troubleshooting/windows-long-paths.
    $longPaths = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled -ErrorAction SilentlyContinue).LongPathsEnabled
    $cmakeDir = Join-Path $Sdk "cmake\$CmakeVersion"
    if (-not $SkipBuild) {
      if ($longPaths -ne 1) { Write-Step 'long paths' 'FAILED' 'LongPathsEnabled is not 1 (enable it as administrator and restart Windows)'; throw 'long paths' }
      if (-not (Test-Path (Join-Path $cmakeDir 'bin\ninja.exe'))) { Write-Step 'cmake' 'FAILED' "CMake $CmakeVersion missing in $Sdk\cmake (Android Studio > SDK Tools > CMake, Show Package Details)"; throw 'cmake' }
      Write-Step 'long paths' 'OK' "LongPathsEnabled=1, CMake $CmakeVersion"
    }
    $buildMobile = Join-Path $BuildRoot 'mobile'
    $apk = Join-Path $buildMobile 'android\app\build\outputs\apk\debug\app-debug.apk'
    if (-not $SkipBuild) {
      New-Item -ItemType Directory -Force -Path $buildMobile | Out-Null
      & robocopy.exe $MobileDir $buildMobile /MIR /XD node_modules android ios .expo dist e2e-results /NFL /NDL /NJH /NP *>&1 | Out-File (Join-Path $Out 'robocopy.log')
      if ($LASTEXITCODE -ge 8) { Write-Step 'build copy' 'FAILED' "robocopy exit $LASTEXITCODE, see robocopy.log"; throw 'robocopy' }
      Write-Step 'build copy' 'OK' $buildMobile
      if ((Invoke-Logged 'pnpm-install' 'pnpm' @('install', '--frozen-lockfile') $buildMobile) -ne 0) { Write-Step 'pnpm install' 'FAILED' 'see pnpm-install.log'; throw 'install' }
      if ((Invoke-Logged 'prebuild' 'npx' @('expo', 'prebuild', '--platform', 'android', '--no-install') $buildMobile) -ne 0) { Write-Step 'expo prebuild' 'FAILED' 'see prebuild.log'; throw 'prebuild' }
      # Only the emulator's CPU type (x86_64 on a PC emulator): a fraction of the native build time.
      $abi = "$(Adb @('shell', 'getprop', 'ro.product.cpu.abi'))".Trim()
      $gradle = Join-Path $buildMobile 'android\gradlew.bat'
      # Native caches from a build with the old CMake keep its paths: start them over.
      foreach ($cache in @('android\app\.cxx', 'android\app\build')) {
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $buildMobile $cache)
      }
      $gradleArgs = @('assembleDebug', '--console=plain', "-PreactNativeArchitectures=$abi", "-Pandroid.cmakeVersion=$CmakeVersion")
      if ((Invoke-Logged 'gradle-assembleDebug' $gradle $gradleArgs (Join-Path $buildMobile 'android')) -ne 0) { Write-Step 'gradle assembleDebug' 'FAILED' "abi $abi, see gradle-assembleDebug.log"; throw 'gradle' }
    }
    if (-not (Test-Path $apk)) { Write-Step 'apk' 'FAILED' "not found: $apk"; throw 'apk' }
    Write-Step 'build apk' 'OK' $apk

    if ((Invoke-Logged 'adb-install' $Adb @('-s', $Device, 'install', '-r', $apk)) -ne 0) { Write-Step 'adb install' 'FAILED' 'see adb-install.log'; throw 'install apk' }
    Write-Step 'adb install' 'OK' $AppId
  }

  # Metro serves the JavaScript (to Expo Go, or to the debug build). A Metro already running for this app (for example
  # `pnpm start` in mobile\) is reused; a port taken by anything else (another project) moves the run to a free port.
  function Get-MetroSlug([int]$Port) {
    try {
      $manifest = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port/" -Headers @{ 'expo-platform' = 'android'; 'accept' = 'application/json' }
      $json = $manifest.Content | ConvertFrom-Json
      if ($json.extra.expoClient.slug) { return $json.extra.expoClient.slug }
      return '(unknown)'
    } catch { return $null }
  }
  function Test-PortFree([int]$Port) {
    -not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  }
  $reuseMetro = $false
  if (-not (Test-PortFree $MetroPort)) {
    $slug = Get-MetroSlug $MetroPort
    if ($slug -eq 'aktiverno') {
      $reuseMetro = $true
    } else {
      $taken = $MetroPort
      $MetroPort = (8082..8099 | Where-Object { Test-PortFree $_ } | Select-Object -First 1)
      if (-not $MetroPort) { Write-Step 'metro' 'FAILED' 'no free port in 8082-8099'; throw 'metro port' }
      Write-Host "Port $taken is used by another server ($slug); using $MetroPort"
      Adb @('reverse', "tcp:$MetroPort", "tcp:$MetroPort") | Out-Null
    }
  }
  if ($reuseMetro) {
    Write-Step 'metro' 'OK' "reusing the running Metro for aktiverno on port $MetroPort (its log stays in its own window)"
  } else {
    $metroArgs = if ($Mode -eq 'expo-go') { "--android --port $MetroPort" } else { "--port $MetroPort" }
    $metro = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "npx expo start $metroArgs > `"$Out\metro.log`" 2>&1") -WorkingDirectory $MobileDir -PassThru -WindowStyle Minimized
    $deadline = (Get-Date).AddMinutes(3)
    while ($true) {
      try {
        $statusContent = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$MetroPort/status").Content
        if ($statusContent -is [byte[]]) { $statusContent = [Text.Encoding]::UTF8.GetString($statusContent) }
        if ($statusContent -match 'packager-status:running') { break }
      } catch {}
      if ((Get-Date) -gt $deadline) { Write-Step 'metro' 'FAILED' 'see metro.log'; throw 'metro' }
      Start-Sleep -Seconds 2
    }
    Write-Step 'metro' 'OK' "port $MetroPort"
  }

  # 5. Start the app, give it time to load the bundle, capture the screen
  Adb @('logcat', '-c') | Out-Null
  $appUrl = "exp://127.0.0.1:$MetroPort"
  if ($Mode -eq 'expo-go') {
    $AppId = 'host.exp.exponent'
    $expoGoInstalled = "$(Adb @('shell', 'pm', 'list', 'packages', $AppId))" -match $AppId
    if (-not $expoGoInstalled -and $reuseMetro) {
      # `expo start --android` installs Expo Go when this script owns Metro. When a compatible Metro was already
      # running, ask that server to perform the same supported "open Android" action instead of waiting for a manual
      # key press. The endpoint also downloads the Expo Go version that matches this Expo SDK.
      try {
        $openResult = Invoke-RestMethod -Method Post -TimeoutSec 180 -Uri "http://127.0.0.1:$MetroPort/_expo/open?platform=android" -Headers @{ 'expo-platform' = 'android' }
        $openResult | ConvertTo-Json -Depth 5 | Out-File (Join-Path $Out 'expo-go-install.log') -Encoding utf8
      } catch {
        $_ | Out-String | Out-File (Join-Path $Out 'expo-go-install.log') -Encoding utf8
        Write-Step 'expo go' 'FAILED' 'automatic install through the running Metro failed; see expo-go-install.log'
        throw 'expo go install'
      }
    }
    $deadline = (Get-Date).AddMinutes(3)
    while (-not ("$(Adb @('shell', 'pm', 'list', 'packages', $AppId))" -match $AppId)) {
      if ((Get-Date) -gt $deadline) { Write-Step 'expo go' 'FAILED' 'Expo Go was not installed on the emulator; see metro.log or expo-go-install.log'; throw 'expo go' }
      Start-Sleep -Seconds 3
    }
    Write-Step 'expo go' 'OK' "$AppId installed, opening $appUrl"
    Adb @('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', $appUrl, $AppId) *>&1 | Out-File (Join-Path $Out 'open-app.log')
  } else {
    Adb @('shell', 'monkey', '-p', $AppId, '-c', 'android.intent.category.LAUNCHER', '1') *>&1 | Out-File (Join-Path $Out 'monkey.log')
  }
  Start-Sleep -Seconds 40
  $appPid = "$(Adb @('shell', 'pidof', $AppId))".Trim()
  # Binary output through a PowerShell pipe is corrupted: capture on the device, then pull.
  Adb @('shell', 'screencap', '-p', '/sdcard/aktiverno-launch.png') | Out-Null
  Adb @('pull', '/sdcard/aktiverno-launch.png', (Join-Path $Out 'launch.png')) | Out-Null
  if ($appPid) { Write-Step 'app launch' 'OK' "pid $appPid, screenshot launch.png" } else { Write-Step 'app launch' 'FAILED' 'process not running, see logcat.txt' }

  # 8. Maestro flows (smoke/login first; order in .maestro/config.yaml)
  $maestro = (Get-Command maestro -ErrorAction SilentlyContinue).Source
  if (-not $maestro) {
    $userMaestro = Join-Path $env:USERPROFILE '.maestro\bin\maestro.bat'
    if (Test-Path $userMaestro) { $maestro = $userMaestro }
  }
  if ($maestro) {
    $flows = Join-Path $MobileDir '.maestro'
    # Sign-in accounts come from the environment (AKTIVERNO_E2E_<ROLE>_EMAIL / _PASSWORD), never from the flows. Unset
    # ones fall back to the local development seed (`pnpm db:seed`, development only), whose password is the email.
    $accounts = @()
    foreach ($role in @(@('PROVIDER', 'organizasyon'), @('AGENCY', 'acente'), @('ADMIN', 'admin'))) {
      $email = [Environment]::GetEnvironmentVariable("AKTIVERNO_E2E_$($role[0])_EMAIL")
      if (-not $email) { $email = "$($role[1])@aktiverno.test" }
      $password = [Environment]::GetEnvironmentVariable("AKTIVERNO_E2E_$($role[0])_PASSWORD")
      if (-not $password) { $password = $email }
      $accounts += @('-e', "$($role[0])_EMAIL=$email", '-e', "$($role[0])_PASSWORD=$password")
    }
    $maestroArgs = @('--device', $Device, 'test') + $accounts + @('-e', "APP_ID=$AppId", '-e', "APP_URL=$appUrl", '-e', "COMPLETE_NUMBER=$CompleteBookingNumber", '-e', "NO_SHOW_NUMBER=$NoShowBookingNumber", '-e', "CREATE_BOOKINGS=$([int]$CreateBookings.IsPresent)", $flows, '--format', 'junit', '--output', (Join-Path $Out 'maestro-report.xml'), '--test-output-dir', (Join-Path $Out 'maestro'))
    $code = Invoke-Logged 'maestro' $maestro $maestroArgs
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
  $result = if ($script:Failed) { 'FAILED' } else { 'PASSED' }
  Add-Content -Path $Summary -Value "`nResult: **$result**" -Encoding utf8
  Write-Host "`nResult: $result - logs in $Out"
  if ($script:Failed) { exit 1 }
}
