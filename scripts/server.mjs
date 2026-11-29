// The AgentLab console: a local web page for the whole loop.
//   node scripts/server.mjs      then open http://localhost:4173
// The page shows the two CLAUDE.md versions, the agent runs as they happen,
// Flagsmith's verdict, and an approval panel. Nothing ships until a person
// types "ship" in that panel.
import { createServer } from 'node:http'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { ENV } from './lib.mjs'
import { refresh, readout, ship } from './agent.mjs'

const PORT = Number(process.env.PORT || 4173)
let cache = { at: 0, value: null }
// The approval record survives restarts, so the gate never offers to ship twice.
const SHIPPED_FILE = `.work/shipped-${ENV.FLAGSMITH_EXPERIMENT_ID}.json`
let shipped = existsSync(SHIPPED_FILE) ? JSON.parse(readFileSync(SHIPPED_FILE, 'utf8')) : null

async function currentReadout(force = false) {
  if (!force && cache.value && Date.now() - cache.at < 8000) return cache.value
  try { cache = { at: Date.now(), value: await readout() } } catch (e) { cache = { at: Date.now(), value: { error: String(e.message) } } }
  return cache.value
}

function runs() {
  if (!existsSync('.work/runs.jsonl')) return []
  const exp = Number(ENV.FLAGSMITH_EXPERIMENT_ID)
  return readFileSync('.work/runs.jsonl', 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.experiment === exp)
}

const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
const body = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { resolve(JSON.parse(s || '{}')) } catch { resolve({}) } }) })

createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(readFileSync('public/index.html'))
    }
    if (req.method === 'GET' && req.url === '/api/state') {
      return json(res, 200, {
        instructions: { control: readFileSync('instructions/control.md', 'utf8'), candidate: readFileSync('instructions/candidate.md', 'utf8') },
        runs: runs(), readout: await currentReadout(), shipped,
        dashboard: `${(ENV.FLAGSMITH_URL || 'http://localhost:8000').replace('127.0.0.1', 'localhost')}/project/${ENV.FLAGSMITH_PROJECT_ID}/environment/${ENV.FLAGSMITH_ENVIRONMENT_KEY}/experiments/${ENV.FLAGSMITH_EXPERIMENT_ID}`,
      })
    }
    if (req.method === 'POST' && req.url === '/api/refresh') {
      const ok = await refresh()
      return json(res, 200, { refreshed: ok, readout: await currentReadout(true) })
    }
    if (req.method === 'POST' && req.url === '/api/ship') {
      // The human gate: the request must carry the word a person typed.
      const { confirm } = await body(req)
      if (String(confirm).trim().toLowerCase() !== 'ship') return json(res, 400, { error: 'Type "ship" to approve.' })
      const r = await currentReadout(true)
      if (shipped || String(r.experiment?.status).toLowerCase() === 'completed') return json(res, 409, { error: 'This experiment is already completed. Nothing more to ship.' })
      if (r.verdict !== 'SHIP CANDIDATE') return json(res, 409, { error: `The rule does not allow shipping: ${r.verdict}` })
      shipped = { ...(await ship(r)), at: new Date().toISOString() }
      mkdirSync('.work', { recursive: true })
      writeFileSync(SHIPPED_FILE, JSON.stringify(shipped, null, 1))
      cache.at = 0
      return json(res, 200, shipped)
    }
    json(res, 404, { error: 'not found' })
  } catch (e) {
    json(res, 500, { error: String(e.message).slice(0, 300) })
  }
}).listen(PORT, () => console.log(`AgentLab console: http://localhost:${PORT}`))
