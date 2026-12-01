// Runs every study side by side, one process per study (each has its own model,
// so each has its own rate limit). Inside a process, runs go one at a time.
//   npm run run:all -- 120
import { spawn } from 'node:child_process'
import { STUDIES } from './lib.mjs'

const runs = process.argv[2] ?? '120'
const children = Object.keys(STUDIES).map((id) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['scripts/run.mjs', runs, '--study', id], { stdio: ['ignore', 'pipe', 'pipe'] })
  const prefix = (chunk) => chunk.toString().split('\n').filter(Boolean).map((l) => `[${id}] ${l}`).join('\n')
  child.stdout.on('data', (c) => console.log(prefix(c)))
  child.stderr.on('data', (c) => console.error(prefix(c)))
  child.on('close', (code) => resolve({ id, code }))
}))
const results = await Promise.all(children)
console.log(`\nAll studies finished: ${results.map((r) => `${r.id} ${r.code === 0 ? 'ok' : `exit ${r.code}`}`).join(', ')}. Next: npm run verdict -- --study <id>`)
