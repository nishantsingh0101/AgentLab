// The AgentLab agent. It reads Flagsmith's result through the Admin API,
// applies the decision rule written before the runs, explains it in plain words,
// and STOPS for a human. Only after a person types "ship" does it:
//   1. complete the experiment in Flagsmith, rolling out the winner, and
//   2. open a pull request that puts the winning CLAUDE.md into the repo.
//   node scripts/verdict.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { ENV, FLAG, VARIANT, METRICS, login, api, all } from './lib.mjs'

const RULE = { minPerArm: 10, chanceToShip: 0.95, maxTokenRise: 0.2 }
const envKey = ENV.FLAGSMITH_ENVIRONMENT_KEY
const expId = ENV.FLAGSMITH_EXPERIMENT_ID
const base = `/api/v1/environments/${envKey}/experiments/${expId}`
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`
const chance = (p) => (p >= 0.995 ? 'over 99%' : p <= 0.005 ? 'under 1%' : `${Math.round(p * 100)}%`)

await login()
const experiment = await api('GET', `${base}/`)
const metricNames = Object.fromEntries((await all(`/api/v1/environments/${envKey}/experiment-metrics/`)).map((m) => [m.id, m.definition?.event]))

// Ask Flagsmith to recompute, then wait for fresh numbers (refreshes are rate limited).
const before = (await api('GET', `${base}/results/`)).results?.as_of
await api('POST', `${base}/results/refresh/`).catch(() => null)
let results
for (let i = 0; i < 30; i++) {
  results = (await api('GET', `${base}/results/`)).results
  if (results?.payload && results.as_of !== before) break
  await wait(4000)
}
if (!results?.payload) throw new Error('Flagsmith has no results yet: run scripts/run.mjs first')

const byEvent = {}
for (const m of results.payload.metrics) byEvent[metricNames[m.metric_id]] = m
const n = (ev, arm) => byEvent[ev]?.variants?.[arm]?.n ?? 0
const mean = (ev, arm) => { const v = byEvent[ev]?.variants?.[arm]; return v && v.n ? v.sum / v.n : 0 }
const inf = (ev) => byEvent[ev]?.inference?.[VARIANT] ?? {}

const lines = []
const say = (s = '') => { lines.push(s); console.log(s) }
say(`# AgentLab readout: ${experiment.name}`)
say()
say(`Hypothesis: ${experiment.hypothesis}`)
say()
say(`Runs: ${n('tests_passed', 'control')} with the current CLAUDE.md, ${n('tests_passed', VARIANT)} with the candidate. Flagsmith computed this at ${results.as_of}.`)
say()
say('| Metric | Current | Candidate | Change | Chance candidate is better |')
say('|---|---|---|---|---|')
const fmt = { tests_passed: (x) => `${Math.round(x * 100)}%`, agent_turns: (x) => x.toFixed(2), tokens_used: (x) => Math.round(x).toString() }
for (const ev of Object.keys(METRICS)) {
  const i = inf(ev)
  say(`| ${METRICS[ev][0]} | ${fmt[ev](mean(ev, 'control'))} | ${fmt[ev](mean(ev, VARIANT))} | ${pct(i.lift ?? 0)} | ${chance(i.chance_to_win ?? 0.5)} |`)
}
say()

const enough = Math.min(n('tests_passed', 'control'), n('tests_passed', VARIANT)) >= RULE.minPerArm
const passWin = (inf('tests_passed').chance_to_win ?? 0) >= RULE.chanceToShip
const passLose = (inf('tests_passed').chance_to_win ?? 1) <= 1 - RULE.chanceToShip
const tokenRise = inf('tokens_used').lift ?? 0
const tokensOk = tokenRise <= RULE.maxTokenRise
say(`Decision rule (written before the runs): ship the candidate only if at least ${RULE.minPerArm} runs per arm, a ${RULE.chanceToShip * 100}% chance it passes more tests, and tokens rise no more than ${RULE.maxTokenRise * 100}%.`)
let verdict = 'INCONCLUSIVE'
if (!enough) verdict = 'NOT ENOUGH RUNS'
else if (passWin && tokensOk) verdict = 'SHIP CANDIDATE'
else if (passLose) verdict = 'KEEP CURRENT'
say(`Verdict: **${verdict}**. ${verdict === 'SHIP CANDIDATE' ? `The candidate passes more tests (${chance(inf('tests_passed').chance_to_win)} chance) and tokens changed ${pct(tokenRise)}.` : 'Nothing will change.'}`)
mkdirSync('.work', { recursive: true })
writeFileSync('.work/readout.md', lines.join('\n') + '\n')
if (verdict !== 'SHIP CANDIDATE') process.exit(0)

// The agent stops here. A person decides.
console.log('\nThe agent will now: complete the Flagsmith experiment (rolling out the candidate) and open a pull request with the new CLAUDE.md.')
const rl = createInterface({ input: process.stdin, output: process.stdout })
const answer = (await rl.question('Type "ship" to approve, anything else to stop: ')).trim().toLowerCase()
rl.close()
if (answer !== 'ship') { console.log('Stopped. Nothing was changed.'); process.exit(0) }

const feature = (await all(`/api/v1/projects/${ENV.FLAGSMITH_PROJECT_ID}/features/?search=${FLAG}`)).find((f) => f.name === FLAG)
const option = feature.multivariate_options.find((o) => o.string_value === VARIANT || o.key === VARIANT)
await api('POST', `${base}/complete/`, { rollout_decision: 'variant', rollout_variant: option.id })
console.log(`- Flagsmith: experiment #${expId} completed, "${VARIANT}" rolled out through ${FLAG}`)

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' })
const branch = `agentlab/ship-claude-md-${expId}`
git('checkout', '-B', branch)
writeFileSync('CLAUDE.md', readFileSync(`instructions/${VARIANT}.md`, 'utf8'))
git('add', 'CLAUDE.md')
git('commit', '-m', `chore: ship the CLAUDE.md that won Flagsmith experiment #${expId}`, '-m', lines.join('\n'))
const pushed = git('push', '-u', 'origin', branch)
if (pushed.status !== 0) { console.log('- Committed on a local branch; no remote to push to.'); process.exit(0) }
const pr = spawnSync('gh', ['pr', 'create', '--title', `Ship the CLAUDE.md that won Flagsmith experiment #${expId}`, '--body-file', '.work/readout.md', '--head', branch], { encoding: 'utf8' })
console.log(pr.status === 0 ? `- Pull request: ${pr.stdout.trim()}` : `- Could not open the pull request: ${pr.stderr.trim()}`)
