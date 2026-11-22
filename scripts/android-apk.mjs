import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { exists, findJavaHome, formatBytes, isWindows, root } from './lib.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const javaFlag = args.indexOf('--java-home')
const explicitJava = javaFlag >= 0 ? args[javaFlag + 1] : undefined
const javaHome = explicitJava ?? findJavaHome()

if (!javaHome) {
  process.stderr.write(
    [
      'No JDK found.',
      'Run: powershell -ExecutionPolicy Bypass -File scripts/setup-windows-env.ps1 -Apply',
      'Or set JAVA_HOME for this shell, for example:',
      "  $env:JAVA_HOME = 'C:\\path\\to\\jdk-21'",
      '',
    ].join('\n')
  )
  process.exitCode = 1
} else {
  const androidDir = path.join(root, 'android')
  const gradle = path.join(androidDir, isWindows ? 'gradlew.bat' : 'gradlew')
  const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')

  if (!existsSync(gradle)) {
    process.stderr.write(`Gradle wrapper not found: ${gradle}\n`)
    process.exitCode = 1
  } else {
    process.stdout.write(`JAVA_HOME=${javaHome}\n`)
    if (dryRun) {
      process.stdout.write(`Would run: ${gradle} assembleDebug\n`)
      process.stdout.write(`APK: ${apk}\n`)
    } else {
      const result = isWindows
        ? spawnSync(`"${gradle}" assembleDebug`, {
            cwd: androidDir,
            env: { ...process.env, JAVA_HOME: javaHome },
            shell: true,
            stdio: 'inherit',
          })
        : spawnSync('sh', [gradle, 'assembleDebug'], {
            cwd: androidDir,
            env: { ...process.env, JAVA_HOME: javaHome },
            stdio: 'inherit',
          })

      if (result.error) {
        process.stderr.write(`Failed to start Gradle: ${result.error.message}\n`)
        process.exitCode = 1
      } else if ((result.status ?? 1) !== 0) {
        process.exitCode = result.status ?? 1
      } else if (exists(apk)) {
        process.stdout.write(`APK: ${apk} (${formatBytes(statSync(apk).size)})\n`)
        process.stdout.write('Install with: pnpm android:install\n')
      } else {
        process.stderr.write(`Gradle finished but APK is missing: ${apk}\n`)
        process.exitCode = 1
      }
    }
  }
}
