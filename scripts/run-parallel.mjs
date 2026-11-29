// Runs the benchmark in several separate processes, so it finishes sooner.
// Each process has its own Flagsmith SDK, so events never mix between runs
// (several SDK instances inside one process can re-send each other's events).
//   node scripts/run-parallel.mjs 120        (3 processes by default, PROCESSES=4 for more)
import { spawn } from 'node:child_process'

const total = Number(process.argv[2] ?? 120)
const processes = Number(process.env.PROCESSES || 3)
const share = Math.ceil(total / processes)
console.log(`${total} agent runs in ${processes} processes`)

const codes = await Promise.all(Array.from({ length: processes }, (_, k) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['scripts/run.mjs', String(share)], { env: { ...process.env, WORKERS: '1' } })
  const tag = `[${k + 1}]`
  const forward = (stream) => {
    let buf = ''
    stream.on('data', (d) => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const l of lines) if (l.trim() && !l.startsWith('Summary') && !l.startsWith('  control') && !l.startsWith('  candidate')) console.log(`${tag} ${l.trim()}`)
    })
  }
  forward(child.stdout); forward(child.stderr)
  child.on('close', resolve)
})))
console.log(codes.every((c) => c === 0) ? 'All runs finished. Open the console, or run npm run verdict.' : 'Some runs failed; see the lines above.')
