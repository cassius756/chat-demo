import { rmSync } from 'node:fs'
import path from 'node:path'
import { root } from './lib.mjs'

const dist = path.join(root, 'dist')
rmSync(dist, { recursive: true, force: true })
process.stdout.write(`Removed ${dist}\n`)
