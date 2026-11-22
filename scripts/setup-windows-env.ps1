#Requires -Version 5.1
<#
.SYNOPSIS
  Prepare the Windows user environment for this repository.

.DESCRIPTION
  Detects a JDK and the Android SDK, then (with -Apply) writes user-level
  JAVA_HOME and ANDROID_HOME. It never edits the machine PATH, because the
  broken Oracle javapath entry lives there and needs administrator rights.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/setup-windows-env.ps1
  powershell -ExecutionPolicy Bypass -File scripts/setup-windows-env.ps1 -Apply
  powershell -ExecutionPolicy Bypass -File scripts/setup-windows-env.ps1 -Apply -AddToPath
#>
param(
  [switch]$Apply,
  [switch]$AddToPath,
  [string]$JavaHome
)

$ErrorActionPreference = 'Stop'

function Find-Jdk {
  param([string]$Explicit)

  $candidates = @()
  if ($Explicit) { $candidates += $Explicit }
  if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }

  $roots = @(
    (Join-Path $env:USERPROFILE 'SoftwareDevelopment\Environment\Java'),
    'C:\Program Files\Java',
    'C:\Program Files\Eclipse Adoptium'
  )
  foreach ($root in $roots) {
    if (Test-Path $root) {
      $candidates += Get-ChildItem $root -Directory -Filter 'jdk*' |
        Sort-Object Name -Descending |
        ForEach-Object { $_.FullName }
    }
  }

  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path (Join-Path $candidate 'bin\java.exe'))) {
      return (Resolve-Path $candidate).Path
    }
  }
  return $null
}

$jdk = Find-Jdk -Explicit $JavaHome
if (-not $jdk) {
  throw 'No JDK found. Pass -JavaHome C:\path\to\jdk-21 or install a JDK 17+.'
}

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path (Join-Path $sdk 'platform-tools\adb.exe'))) {
  throw "Android SDK not found at $sdk. Set ANDROID_HOME or install the SDK."
}

$platformTools = Join-Path $sdk 'platform-tools'
$cmdlineTools = Join-Path $sdk 'cmdline-tools\latest\bin'

Write-Host "JDK:        $jdk"
Write-Host "Android SDK: $sdk"

$machinePath = ([Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';') |
  Where-Object { $_ }
$oracle = $machinePath | Where-Object { $_ -match 'Oracle\\Java\\javapath' }
if ($oracle) {
  Write-Host ''
  Write-Host '[warn] The machine PATH still contains the Oracle javapath shim:' -ForegroundColor Yellow
  Write-Host "       $($oracle -join ', ')"
  Write-Host '       JAVA_HOME fixes sdkmanager/Gradle, but a bare "java" may still be broken.'
  Write-Host '       Remove or reorder that entry in the system PATH (administrator required).'
}

if (-not $Apply) {
  Write-Host ''
  Write-Host 'Dry run. Re-run with -Apply to write user-level JAVA_HOME and ANDROID_HOME.'
  Write-Host 'Add -AddToPath to also append platform-tools and cmdline-tools to the user PATH.'
  return
}

$backupDir = Join-Path $env:LOCALAPPDATA 'chat-demo'
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$backupFile = Join-Path $backupDir ("env-backup-{0}.json" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
[ordered]@{
  timestamp   = (Get-Date).ToString('o')
  javaHome    = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User')
  androidHome = [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User')
  path        = [Environment]::GetEnvironmentVariable('Path', 'User')
} | ConvertTo-Json | Set-Content -Path $backupFile -Encoding UTF8
Write-Host "Backup: $backupFile"

[Environment]::SetEnvironmentVariable('JAVA_HOME', $jdk, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_HOME', $sdk, 'User')

if ($AddToPath) {
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @()
  if ($userPath) { $parts = $userPath -split ';' | Where-Object { $_ } }
  foreach ($entry in @($platformTools, $cmdlineTools)) {
    if ($parts -notcontains $entry) { $parts += $entry }
  }
  [Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')
  Write-Host 'Appended platform-tools and cmdline-tools to the user PATH.'
}

Write-Host ''
Write-Host 'Done. Open a new terminal, then run:'
Write-Host "  & '$jdk\bin\java.exe' -version"
Write-Host '  sdkmanager --list_installed'
Write-Host '  adb devices'
Write-Host '  pnpm check:env'
