// Runs the coding agent on the benchmark, once per Flagsmith identity.
// Flagsmith decides which CLAUDE.md each run gets; real tests grade the code;
// the results go back to Flagsmith as events.
//   node scripts/run.mjs 40
import { mkdirSync, writeFileSync, readFileSync, rmSync, appendFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createFlagsmithInstance } from '@flagsmith/flagsmith/isomorphic'
import { TASKS } from '../bench/tasks.mjs'
import { ENV, BASE, FLAG, CONTROL } from './lib.mjs'

const RUNS = Number(process.argv[2] ?? 40)
// Like a real agent iterating on CI: up to three tries, each seeing the failing tests.
const MAX_TURNS = Number(ENV.MAX_TURNS || 3)
const MODEL = ENV.GROQ_MODEL || 'qwen/qwen3.8-27b'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (!ENV.FLAGSMITH_ENVIRONMENT_KEY || !ENV.GROQ_API_KEY) throw new Error('run scripts/setup.mjs first, and set GROQ_API_KEY in .env')

/** One model call. Returns the file content and the tokens it cost. */
async function ask(messages) {
  // Free-tier limits are per minute: back off and keep trying rather than give up.
  for (let attempt = 0; attempt < 40; attempt++) {
    let res
    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ENV.GROQ_API_KEY}` },
        body: JSON.stringify({ model: MODEL, temperature: 0.2, max_tokens: 1200, messages }),
        // A request that hangs would block this run forever: give up after a minute and retry.
        signal: AbortSignal.timeout(60_000),
      })
    } catch {
      // A dropped or hung connection is not an answer: wait and try again.
      await wait(5000)
      continue
    }
    if (res.status === 429) { await wait(Number(res.headers.get('retry-after') || 8) * 1000 + 500 + Math.random() * 3000); continue }
    if (!res.ok) throw new Error(`model ${res.status} ${(await res.text()).slice(0, 200)}`)
    let data
    try { data = await res.json() } catch { await wait(3000); continue }
    const raw = data.choices?.[0]?.message?.content ?? ''
    const code = raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?```(?:javascript|js|mjs)?\n/, '').replace(/```[\s\S]*$/, '').trim()
    return { code, tokens: data.usage?.total_tokens ?? 0 }
  }
  throw new Error('model kept rate limiting')
}

/** Runs the hidden test for a task against the agent's file. */
function grade(dir, task) {
  writeFileSync(join(dir, 'check.mjs'), `import assert from 'node:assert/strict'\n${task.test}\nconsole.log('PASS')\n`)
  const r = spawnSync(process.execPath, ['check.mjs'], { cwd: dir, encoding: 'utf8', timeout: 10_000 })
  return { pass: r.status === 0 && r.stdout.includes('PASS'), output: `${r.stdout}\n${r.stderr}`.trim().split('\n').slice(0, 12).join('\n') }
}

async function agent(instructions, task, dir) {
  const messages = [
    { role: 'system', content: `${instructions}\n\nReply with only the complete contents of ${task.file}, in one JavaScript code block.` },
    { role: 'user', content: `Ticket: ${task.ticket}\nCreate the file ${task.file}.` },
  ]
  let tokens = 0
  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const { code, tokens: t } = await ask(messages)
    tokens += t
    writeFileSync(join(dir, task.file), code)
    const result = grade(dir, task)
    if (result.pass || turn === MAX_TURNS) return { pass: result.pass, turns: turn, tokens }
    // Like CI on a pull request: the agent sees the failing test output once.
    messages.push({ role: 'assistant', content: '```js\n' + code + '\n```' }, { role: 'user', content: `The tests failed:\n${result.output}\nFix ${task.file}.` })
  }
}

// Unique per process, so parallel processes never share an identity.
const stamp = `${Date.now().toString(36)}${process.pid.toString(36)}`
const tally = {}
// One run at a time by default. Several SDK instances in one process re-sent each
// other's buffered events in our experiment #16, so parallel runs (WORKERS=3)
// should only be used with separate processes.
const WORKERS = Number(ENV.WORKERS || 1)
let next = 0
await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (next < RUNS) {
    const i = next++
    // One failed run is logged and skipped; it never stops the batch.
    await runOne(i).catch((e) => console.log(`${String(i + 1).padStart(3)}/${RUNS}  skipped: ${e.message}`))
  }
}))

async function runOne(i) {
  const identity = `run_${stamp}_${String(i).padStart(3, '0')}`
  const fs = createFlagsmithInstance()
  // Never wait forever on Flagsmith either; a timed-out run is logged and skipped.
  await Promise.race([
    fs.init({ environmentID: ENV.FLAGSMITH_ENVIRONMENT_KEY, api: `${BASE}/api/v1/`, identity, cacheFlags: false, enableEvents: true, eventProcessorConfig: { eventsApiUrl: `${BASE}/api/` } }),
    wait(20_000).then(() => { throw new Error('Flagsmith did not answer in 20 seconds') }),
  ])
  const arm = String(fs.getExperimentFlag(FLAG)?.value ?? CONTROL)
  const instructions = readFileSync(`instructions/${arm}.md`, 'utf8')
  const task = TASKS[i % TASKS.length]
  const dir = join('.work', identity)
  mkdirSync(dir, { recursive: true })
  const r = await agent(instructions, task, dir)
  fs.trackEvent('tests_passed', { value: r.pass ? 1 : 0 })
  fs.trackEvent('agent_turns', { value: r.turns })
  fs.trackEvent('tokens_used', { value: r.tokens })
  // The SDK flush can stay pending in plain Node; the batch is sent either way.
  await Promise.race([fs.flushEvents(), wait(2500)])
  rmSync(dir, { recursive: true, force: true })
  const t = (tally[arm] ??= { runs: 0, passed: 0, firstTry: 0, turns: 0, tokens: 0 })
  t.runs++; t.passed += r.pass ? 1 : 0; t.firstTry += r.pass && r.turns === 1 ? 1 : 0; t.turns += r.turns; t.tokens += r.tokens
  // A line per run for the console's live feed (no code, no secrets).
  appendFileSync('.work/runs.jsonl', JSON.stringify({ experiment: Number(ENV.FLAGSMITH_EXPERIMENT_ID), identity, arm, task: task.id, pass: r.pass, turns: r.turns, tokens: r.tokens, at: new Date().toISOString() }) + '\n')
  console.log(`${String(i + 1).padStart(3)}/${RUNS}  ${arm.padEnd(9)}  ${task.id.padEnd(9)}  ${r.pass ? 'PASS' : 'FAIL'}  turns ${r.turns}  tokens ${r.tokens}`)
}

// Give the last event batch time to leave before the process exits.
await wait(4000)
console.log('\nSummary (this run):')
for (const [arm, t] of Object.entries(tally)) {
  console.log(`  ${arm.padEnd(9)} runs ${t.runs}  passed ${t.passed}  first try ${t.firstTry}  avg turns ${(t.turns / t.runs).toFixed(2)}  avg tokens ${Math.round(t.tokens / t.runs)}`)
}
writeFileSync('.work/last-run.json', JSON.stringify({ at: new Date().toISOString(), model: MODEL, tally }, null, 1))
