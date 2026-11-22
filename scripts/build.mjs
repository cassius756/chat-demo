import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'

const cli = path.join(root, 'node_modules', '@rspack', 'cli', 'bin', 'rspack.js')
if (!existsSync(cli)) {
  process.stderr.write('rspack CLI not found; run pnpm install first.\n')
  process.exitCode = 1
} else {
  const result = spawnSync(process.execPath, [cli, 'build', '-c', 'rspack.config.ts'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'inherit',
  })
  if (result.error) {
    process.stderr.write(`Failed to start rspack: ${result.error.message}\n`)
    process.exitCode = 1
  } else {
    process.exitCode = result.status ?? 1
  }
}
