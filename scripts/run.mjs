// Runs the coding agent on the benchmark, once per Flagsmith identity, for one study.
// Flagsmith decides which CLAUDE.md each run gets; the tests grade the code;
// the results go back to Flagsmith as events.
//   node scripts/run.mjs 120 --study conventions
//
// One run at a time, one SDK instance at a time: in experiment #16, several SDK
// instances in one process re-sent each other's events. Run studies side by side
// as separate processes (npm run run:all).
import { mkdirSync, readFileSync, rmSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFlagsmithInstance } from '@flagsmith/flagsmith/isomorphic'
import { TASKS } from '../bench/tasks.mjs'
import { prepare } from '../bench/grade.mjs'
import { solve } from './coder.mjs'
import { ENV, BASE, CONTROL, MAX_TURNS, currentStudy } from './lib.mjs'

const study = currentStudy()
const RUNS = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 120)
const INIT_TIMEOUT_MS = 20_000
const FLUSH_WAIT_MS = 2500
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (!ENV.FLAGSMITH_ENVIRONMENT_KEY || !study.experimentId) throw new Error(`Run \`npm run setup\` first (no experiment for study "${study.id}").`)
if (!ENV.GROQ_API_KEY) throw new Error('Set GROQ_API_KEY in .env.')

// Unique per process, so two processes never share an identity.
const stamp = `${Date.now().toString(36)}${process.pid.toString(36)}`
const tally = {}
mkdirSync('.work/runs', { recursive: true })

/** The instruction file for a flag value; anything unexpected is a setup error, not a silent fallback. */
function instructionsFor(value) {
  if (value !== CONTROL && value !== study.candidate) throw new Error(`Flagsmith served "${value}", which is not an arm of study "${study.id}"`)
  return readFileSync(`instructions/${value}.md`, 'utf8')
}

async function runOne(i) {
  const identity = `${study.id}_${stamp}_${String(i).padStart(3, '0')}`
  const flagsmith = createFlagsmithInstance()
  await Promise.race([
    flagsmith.init({ environmentID: ENV.FLAGSMITH_ENVIRONMENT_KEY, api: `${BASE}/api/v1/`, identity, cacheFlags: false, enableEvents: true, eventProcessorConfig: { eventsApiUrl: `${BASE}/api/` } }),
    wait(INIT_TIMEOUT_MS).then(() => { throw new Error(`Flagsmith did not answer in ${INIT_TIMEOUT_MS / 1000} seconds`) }),
  ])
  // Reading the experiment flag records the exposure.
  const value = String(flagsmith.getExperimentFlag(study.flag)?.value ?? CONTROL)
  const arm = value === CONTROL ? 'control' : 'candidate'
  const instructions = instructionsFor(value)
  const task = TASKS[i % TASKS.length]
  const dir = join('.work', 'runs', identity)
  prepare(dir, instructions)
  const r = await solve({ env: ENV, model: study.model, instructions, task, dir, maxTurns: MAX_TURNS })
  flagsmith.trackEvent('tests_passed', { value: r.pass ? 1 : 0 })
  flagsmith.trackEvent('agent_turns', { value: r.turns })
  flagsmith.trackEvent('tokens_used', { value: r.tokens })
  // The SDK flush can stay pending in plain Node; the batch is sent either way.
  await Promise.race([flagsmith.flushEvents(), wait(FLUSH_WAIT_MS)])
  rmSync(dir, { recursive: true, force: true })

  const t = (tally[arm] ??= { runs: 0, passed: 0, turns: 0, tokens: 0 })
  t.runs++; t.passed += r.pass ? 1 : 0; t.turns += r.turns; t.tokens += r.tokens
  // One line per run: the console's live feed and the data-integrity check read it.
  appendFileSync('.work/runs.jsonl', JSON.stringify({
    study: study.id, experiment: Number(study.experimentId), model: study.model, identity, arm, task: task.id,
    pass: r.pass, turns: r.turns, tokens: r.tokens, toolCalls: r.toolCalls, ...(r.error ? { error: r.error } : {}), at: new Date().toISOString(),
  }) + '\n')
  console.log(`${String(i + 1).padStart(3)}/${RUNS}  ${arm.padEnd(9)}  ${task.id.padEnd(10)}  ${r.pass ? 'PASS' : 'FAIL'}  turns ${r.turns}  tools ${r.toolCalls}  tokens ${r.tokens}${r.error ? `  (error: ${r.error})` : ''}`)
}

console.log(`Study "${study.id}": ${study.name}. Experiment #${study.experimentId}, model ${study.model}, ${RUNS} runs.\n`)
for (let i = 0; i < RUNS; i++) {
  // A run that cannot even start (Flagsmith down) is logged and skipped; it was never exposed.
  await runOne(i).catch((e) => console.log(`${String(i + 1).padStart(3)}/${RUNS}  skipped before exposure: ${e.message}`))
}

// Give the last event batch time to leave before the process exits.
await wait(4000)
console.log('\nSummary (this run):')
for (const [arm, t] of Object.entries(tally)) {
  console.log(`  ${arm.padEnd(9)} runs ${t.runs}  passed ${t.passed}  avg turns ${(t.turns / t.runs).toFixed(2)}  avg tokens ${Math.round(t.tokens / t.runs)}`)
}
writeFileSync(`.work/last-run-${study.id}.json`, JSON.stringify({ at: new Date().toISOString(), study: study.id, model: study.model, tally }, null, 1))
