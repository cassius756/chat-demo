import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { findAdb, findAndroidSdk, formatBytes, isWindows, root } from './lib.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const sdk = findAndroidSdk()
const apk = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')

if (!sdk) {
  process.stderr.write(
    'Android SDK not found. Set ANDROID_HOME or run scripts/setup-windows-env.ps1 -Apply.\n'
  )
  process.exitCode = 1
} else if (!existsSync(apk)) {
  process.stderr.write(`APK not found: ${apk}\nRun "pnpm android:apk" first.\n`)
  process.exitCode = 1
} else {
  const adb = findAdb(sdk)
  if (!existsSync(adb)) {
    process.stderr.write(`adb not found: ${adb}\n`)
    process.exitCode = 1
  } else if (dryRun) {
    process.stdout.write(`Would run: ${adb} install -r ${apk}\n`)
    process.stdout.write(`APK: ${apk} (${formatBytes(statSync(apk).size)})\n`)
  } else {
    const result = spawnSync(adb, ['install', '-r', apk], { stdio: 'inherit' })
    if (result.error) {
      process.stderr.write(`Failed to start adb: ${result.error.message}\n`)
      process.exitCode = 1
    } else {
      process.exitCode = result.status ?? 1
    }
    if (isWindows && (result.status ?? 1) !== 0) {
      process.stderr.write(
        'If more than one device is connected, set ANDROID_SERIAL to the target serial.\n'
      )
    }
  }
}
