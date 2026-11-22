import { existsSync, readFileSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const isWindows = process.platform === 'win32'

export const exists = (value) =>
  typeof value === 'string' && value.length > 0 && existsSync(value)

export const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')

/** 读取 Gradle / Android 风格的 key=value 属性文件，忽略注释与空行 */
export const parseProperties = (text) => {
  const result = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue
    }
    const index = line.search(/[=:]/)
    if (index <= 0) {
      continue
    }
    result[line.slice(0, index).trim()] = line.slice(index + 1).trim()
  }
  return result
}

const javaBinary = (home) => path.join(home, 'bin', isWindows ? 'java.exe' : 'java')

const childDirs = (base) => {
  if (!existsSync(base)) {
    return []
  }
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(base, entry.name))
    .sort()
    .reverse()
}

/**
 * 查找 JDK：JAVA_HOME / JDK_HOME → android/local.properties 的 java.home →
 * 常见安装目录。仓库内不再写死本机路径；推荐用 scripts/setup-windows-env.ps1 设置 JAVA_HOME。
 */
export const findJavaHome = () => {
  const local = parseProperties(readText(path.join(root, 'android', 'local.properties')))
  const candidates = [process.env.JAVA_HOME, process.env.JDK_HOME, local['java.home']]

  if (isWindows) {
    const homes = [process.env.USERPROFILE, os.homedir()]
    for (const home of homes) {
      if (home) {
        candidates.push(...childDirs(path.join(home, 'SoftwareDevelopment', 'Environment', 'Java')))
      }
    }
    candidates.push(...childDirs('C:\\Program Files\\Java'))
    candidates.push(...childDirs('C:\\Program Files\\Eclipse Adoptium'))
  } else {
    candidates.push(...childDirs('/usr/lib/jvm'))
  }

  return candidates.find((home) => exists(home) && exists(javaBinary(home))) ?? null
}

/** 查找 Android SDK：ANDROID_HOME / ANDROID_SDK_ROOT → local.properties 的 sdk.dir → 默认目录 */
export const findAndroidSdk = () => {
  const local = parseProperties(readText(path.join(root, 'android', 'local.properties')))
  const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, local['sdk.dir']]
  if (isWindows && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'))
  } else {
    candidates.push(path.join(os.homedir(), 'Android', 'Sdk'))
  }
  return candidates.find((sdk) => exists(sdk) && exists(path.join(sdk, 'platform-tools'))) ?? null
}

export const findAdb = (sdk) =>
  path.join(sdk, 'platform-tools', isWindows ? 'adb.exe' : 'adb')

export const formatBytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`
