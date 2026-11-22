import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  exists,
  findAdb,
  findAndroidSdk,
  findJavaHome,
  isWindows,
  root,
} from './lib.mjs'

const args = new Set(process.argv.slice(2))
const skipAndroid = args.has('--skip-android')
const strict = args.has('--strict')
let failures = 0
let warnings = 0

const line = (kind, message) => {
  const label = kind === 'ok' ? '[ok]' : kind === 'warn' ? '[warn]' : '[fail]'
  process.stdout.write(`${label} ${message}\n`)
}
const ok = (message) => line('ok', message)
const warn = (message) => {
  warnings += 1
  line('warn', message)
}
const fail = (message) => {
  failures += 1
  line('fail', message)
}

const atLeast = (actual, minimum) => {
  const a = String(actual).split('.').map(Number)
  const b = String(minimum).split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const left = a[i] ?? 0
    const right = b[i] ?? 0
    if (left !== right) {
      return left > right
    }
  }
  return true
}

// Node
if (atLeast(process.versions.node, '22.12.0')) {
  ok(`Node ${process.versions.node}`)
} else {
  fail(`Node ${process.versions.node} is older than 22.12.0`)
}

// package.json 中的版本约束与实际安装状态
let pkg = {}
try {
  pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
} catch (error) {
  fail(`Cannot read package.json: ${error.message}`)
}
if (pkg.packageManager) {
  ok(`packageManager ${pkg.packageManager}`)
} else {
  warn('package.json has no packageManager; pnpm version is not pinned')
}
if (pkg.engines?.node && atLeast(process.versions.node, pkg.engines.node.replace(/[^\d.]/g, ''))) {
  ok(`Node satisfies engines.node (${pkg.engines.node})`)
}

const modulesFile = path.join(root, 'node_modules', '.modules.yaml')
if (existsSync(modulesFile)) {
  const modules = readFileSync(modulesFile, 'utf8')
  const installed = /packageManager:\s*pnpm@([^\s]+)/.exec(modules)?.[1]
  const pinned = /^pnpm@(.+)$/.exec(pkg.packageManager ?? '')?.[1]
  if (installed) {
    ok(`pnpm installed tree: ${installed}`)
    if (pinned && installed !== pinned) {
      warn(`node_modules was installed by pnpm ${installed}, package.json pins ${pinned}`)
    }
  }
  const linker = /nodeLinker:\s*(\w+)/.exec(modules)?.[1]
  if (linker) {
    ok(`node_modules layout: ${linker}`)
  }
} else {
  warn('node_modules/.modules.yaml not found; run pnpm install')
}

// JDK
const javaHome = findJavaHome()
if (!javaHome) {
  fail('No JDK found; set JAVA_HOME or run scripts/setup-windows-env.ps1 -Apply')
} else {
  ok(`JDK home: ${javaHome}`)
  const java = path.join(javaHome, 'bin', isWindows ? 'java.exe' : 'java')
  const result = spawnSync(java, ['-version'], { encoding: 'utf8' })
  const version = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split(/\r?\n/)[0]
  if (result.error) {
    if (result.error.code === 'EPERM') {
      warn(`Cannot execute ${java} in this environment (EPERM); verify manually`)
    } else {
      fail(`Cannot run ${java}: ${result.error.message}`)
    }
  } else if ((result.status ?? 1) !== 0) {
    fail(`${java} -version exited with ${result.status}`)
  } else {
    ok(version)
  }
  if (!process.env.JAVA_HOME) {
    warn('JAVA_HOME is not set in this shell; sdkmanager and a bare gradlew may fail')
  }
}

// Android SDK / adb / device
if (skipAndroid) {
  ok('Android checks skipped (--skip-android)')
} else {
  const sdk = findAndroidSdk()
  if (!sdk) {
    fail('Android SDK not found; set ANDROID_HOME or run scripts/setup-windows-env.ps1 -Apply')
  } else {
    ok(`Android SDK: ${sdk}`)
    if (!process.env.ANDROID_HOME) {
      warn('ANDROID_HOME is not set in this shell; tooling relies on local.properties')
    }
    const platform = path.join(sdk, 'platforms', 'android-36')
    if (exists(platform)) {
      ok('platforms/android-36')
    } else {
      fail('platforms/android-36 is missing; run sdkmanager "platforms;android-36"')
    }
    const buildTools = path.join(sdk, 'build-tools')
    const buildToolsDirs = exists(buildTools)
      ? readdirSync(buildTools, { withFileTypes: true }).filter((entry) => entry.isDirectory())
      : []
    if (buildToolsDirs.length > 0) {
      ok(`build-tools: ${buildToolsDirs.map((entry) => entry.name).sort().join(', ')}`)
    } else {
      fail('No Android build-tools installed')
    }
    const adb = findAdb(sdk)
    if (exists(adb)) {
      ok(`adb: ${adb}`)
      const devices = spawnSync(adb, ['devices'], { encoding: 'utf8' })
      const attached = `${devices.stdout ?? ''}`
        .split(/\r?\n/)
        .filter((row) => /\tdevice$/.test(row))
      if (devices.error) {
        warn(`adb devices failed: ${devices.error.message}`)
      } else if (attached.length === 0) {
        warn('No Android device attached (or not authorized)')
      } else {
        ok(`devices: ${attached.map((row) => row.split('\t')[0]).join(', ')}`)
      }
    } else {
      fail(`adb not found under ${sdk}`)
    }
  }
}

// PATH / shim 提示（Windows）
if (isWindows) {
  const entries = (process.env.PATH ?? '').split(';').filter(Boolean)
  const oracleIndex = entries.findIndex((entry) => /Oracle\\Java\\javapath/i.test(entry))
  const jdkIndex = javaHome
    ? entries.findIndex(
        (entry) => entry.toLowerCase() === path.join(javaHome, 'bin').toLowerCase()
      )
    : -1
  if (oracleIndex >= 0) {
    warn('PATH still contains the Oracle javapath shim; a bare "java" may be broken')
    if (jdkIndex < 0 || oracleIndex < jdkIndex) {
      warn('Oracle javapath appears before the JDK in PATH; remove or reorder it manually')
    }
  }
  if (!entries.some((entry) => /platform-tools/i.test(entry))) {
    warn('platform-tools is not on PATH; use pnpm android:install or add it manually')
  }
  if (!process.env.JAVA_HOME && !process.env.ANDROID_HOME) {
    warn(
      'This shell predates the user-level setup; restart the terminal, or export JAVA_HOME/ANDROID_HOME manually'
    )
  }
}

process.stdout.write(
  `\n${failures === 0 ? 'Environment is usable.' : `${failures} blocking issue(s).`}` +
    `${warnings > 0 ? ` ${warnings} warning(s).` : ''}\n`
)
if (failures > 0 || (strict && warnings > 0)) {
  process.exitCode = 1
}
