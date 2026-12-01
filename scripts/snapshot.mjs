// Builds the public replay of the console (docs/replay) from the real state of
// every registered study: the same page, fed recorded data instead of the API,
// with the approval box disabled. Published with GitHub Pages.
//   node scripts/snapshot.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { REGISTERED, STUDIES, readEnv } from './lib.mjs'
import { refresh } from './agent.mjs'
import { state } from './server.mjs'

const OUT = 'docs/replay'
mkdirSync(`${OUT}/data`, { recursive: true })

const ready = REGISTERED.filter((id) => readEnv()[`FLAGSMITH_EXPERIMENT_${id.toUpperCase()}`])
if (ready.length === 0) throw new Error('No study is set up. Run `npm run setup` first.')

for (const id of ready) {
  const study = { id, ...STUDIES[id], experimentId: readEnv()[`FLAGSMITH_EXPERIMENT_${id.toUpperCase()}`] }
  await refresh(study).catch(() => false)
  const s = await state(study)
  // The replay never links to a local Flagsmith, and only lists studies that have a file.
  const recorded = { ...s, studies: ready, dashboard: null, recordedAt: new Date().toISOString() }
  writeFileSync(`${OUT}/data/${id}.json`, JSON.stringify(recorded))
  console.log(`- ${id}: ${s.runs.length} runs, verdict ${s.readout?.verdict ?? 'n/a'}`)
}

const page = readFileSync('public/index.html', 'utf8').replace(
  '<script>',
  `<script>window.AGENTLAB_REPLAY = ${JSON.stringify({ first: ready[0] })}</script>\n<script>`,
)
writeFileSync(`${OUT}/index.html`, page)
console.log(`- wrote ${OUT}/index.html`)
