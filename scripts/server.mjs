// The AgentLab console: a local web page for the whole loop.
//   npm run console      then open http://localhost:4173
// The page shows each study's two CLAUDE.md versions, the agent runs as they
// happen, Flagsmith's verdict, the data check, and an approval panel. Nothing
// ships until a person types "ship" in that panel.
import { createServer } from 'node:http'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { ENV, STUDIES, CONTROL, readEnv } from './lib.mjs'
import { refresh, readout, ship } from './agent.mjs'

const PORT = Number(process.env.PORT || 4173)
const READOUT_CACHE_MS = 8000
const cache = {}

/** A study with its experiment id from .env, or null if it is not set up. */
function studyById(id) {
  if (!STUDIES[id]) return null
  const experimentId = readEnv()[`FLAGSMITH_EXPERIMENT_${id.toUpperCase()}`]
  return experimentId ? { id, ...STUDIES[id], experimentId } : null
}
const shippedFile = (study) => `.work/shipped-${study.id}-${study.experimentId}.json`
const shippedRecord = (study) => (existsSync(shippedFile(study)) ? JSON.parse(readFileSync(shippedFile(study), 'utf8')) : null)

async function currentReadout(study, force = false) {
  const hit = cache[study.id]
  if (!force && hit && Date.now() - hit.at < READOUT_CACHE_MS) return hit.value
  let value
  try { value = await readout(study) } catch (e) { value = { error: String(e.message) } }
  cache[study.id] = { at: Date.now(), value }
  return value
}

function runs(study) {
  if (!existsSync('.work/runs.jsonl')) return []
  const exp = Number(study.experimentId)
  return readFileSync('.work/runs.jsonl', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.experiment === exp && r.study === study.id)
}

const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
const body = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { resolve(JSON.parse(s || '{}')) } catch { resolve({}) } }) })

/** Everything the page shows for one study. Also what the static replay site is built from. */
export async function state(study) {
  return {
    study: { id: study.id, name: study.name, flag: study.flag, model: study.model, candidate: study.candidate },
    studies: Object.keys(STUDIES).filter((id) => studyById(id)),
    instructions: { control: readFileSync(`instructions/${CONTROL}.md`, 'utf8'), candidate: readFileSync(`instructions/${study.candidate}.md`, 'utf8') },
    runs: runs(study), readout: await currentReadout(study), shipped: shippedRecord(study),
    dashboard: `${(ENV.FLAGSMITH_URL || 'http://localhost:8000').replace('127.0.0.1', 'localhost')}/project/${readEnv().FLAGSMITH_PROJECT_ID}/environment/${readEnv().FLAGSMITH_ENVIRONMENT_KEY}/experiments/${study.experimentId}`,
  }
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(readFileSync('public/index.html'))
  }
  const first = Object.keys(STUDIES).find((id) => studyById(id))
  const study = studyById(url.searchParams.get('study') || first || '')
  if (url.pathname.startsWith('/api/') && !study) return json(res, 404, { error: 'No study is set up. Run `npm run setup` first.' })
  if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, await state(study))
  if (req.method === 'POST' && url.pathname === '/api/refresh') {
    const ok = await refresh(study)
    return json(res, 200, { refreshed: ok, readout: await currentReadout(study, true) })
  }
  if (req.method === 'POST' && url.pathname === '/api/ship') {
    // The human gate: the request must carry the word a person typed.
    const { confirm } = await body(req)
    if (String(confirm).trim().toLowerCase() !== 'ship') return json(res, 400, { error: 'Type "ship" to approve.' })
    const r = await currentReadout(study, true)
    if (shippedRecord(study) || String(r.experiment?.status).toLowerCase() === 'completed') return json(res, 409, { error: 'This experiment is already completed. Nothing more to ship.' })
    if (r.verdict !== 'SHIP CANDIDATE') return json(res, 409, { error: `The rule does not allow shipping: ${r.verdict}` })
    const shipped = { ...(await ship(r, study)), at: new Date().toISOString() }
    mkdirSync('.work', { recursive: true })
    writeFileSync(shippedFile(study), JSON.stringify(shipped, null, 1))
    delete cache[study.id]
    return json(res, 200, shipped)
  }
  json(res, 404, { error: 'not found' })
}

if (process.argv[1]?.endsWith('server.mjs')) {
  createServer((req, res) => handle(req, res).catch((e) => json(res, 500, { error: String(e.message).slice(0, 300) })))
    .listen(PORT, () => console.log(`AgentLab console: http://localhost:${PORT}`))
}
