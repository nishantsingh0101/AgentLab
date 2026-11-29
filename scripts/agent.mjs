// The AgentLab agent: reads Flagsmith's result, applies the decision rule, and,
// only when a person has approved, ships the winner. Used by the terminal
// command (verdict.mjs) and the console (server.mjs), so both follow one rule.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { ENV, FLAG, VARIANT, METRICS, login, api, all } from './lib.mjs'

export const RULE = { minPerArm: 10, chanceToShip: 0.95, maxTokenRise: 0.2 }
const envKey = () => ENV.FLAGSMITH_ENVIRONMENT_KEY
const expPath = () => `/api/v1/environments/${envKey()}/experiments/${ENV.FLAGSMITH_EXPERIMENT_ID}`
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const chance = (p) => (p >= 0.995 ? 'over 99%' : p <= 0.005 ? 'under 1%' : `${Math.round(p * 100)}%`)
const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`

let loggedIn = false
async function ensureLogin() { if (!loggedIn) { await login(); loggedIn = true } }

/** Asks Flagsmith to recompute (rate limited), and waits for fresh numbers if it agreed. */
export async function refresh() {
  await ensureLogin()
  const before = (await api('GET', `${expPath()}/results/`)).results?.as_of
  const ok = await api('POST', `${expPath()}/results/refresh/`).then(() => true, () => false)
  if (!ok) return false
  for (let i = 0; i < 30; i++) {
    const r = (await api('GET', `${expPath()}/results/`)).results
    if (r?.payload && r.as_of !== before) return true
    await wait(3000)
  }
  return false
}

/**
 * The decision rule, written before any run. Pure, so it is unit tested.
 * metrics: [{ event, n: { control, candidate }, chance, lift }]
 */
export function decide(metrics, rule = RULE) {
  const primary = metrics.find((m) => m.event === 'tests_passed')
  const tokens = metrics.find((m) => m.event === 'tokens_used')
  if (!primary || Math.min(primary.n.control, primary.n.candidate) < rule.minPerArm) return 'NOT ENOUGH RUNS'
  // Flagsmith only computes a chance to win once each arm has 50 identities.
  if (primary.chance == null) return 'WAITING FOR FLAGSMITH'
  if (primary.chance >= rule.chanceToShip && tokens?.lift != null && tokens.lift <= rule.maxTokenRise) return 'SHIP CANDIDATE'
  if (primary.chance <= 1 - rule.chanceToShip) return 'KEEP CURRENT'
  return 'INCONCLUSIVE'
}

/** Flagsmith's current numbers, shaped for people, with the verdict under the rule. */
export async function readout() {
  await ensureLogin()
  const experiment = await api('GET', `${expPath()}/`)
  const names = Object.fromEntries((await all(`/api/v1/environments/${envKey()}/experiment-metrics/`)).map((m) => [m.id, m.definition?.event]))
  const results = (await api('GET', `${expPath()}/results/`)).results
  const byEvent = {}
  for (const m of results?.payload?.metrics ?? []) byEvent[names[m.metric_id]] = m
  const arm = (ev, a) => byEvent[ev]?.variants?.[a]
  const mean = (ev, a) => { const v = arm(ev, a); return v && v.n ? v.sum / v.n : null }
  const metrics = Object.entries(METRICS).map(([event, [label, , direction]]) => {
    const inf = byEvent[event]?.inference?.[VARIANT] ?? {}
    return { event, label, direction, control: mean(event, 'control'), candidate: mean(event, VARIANT),
      n: { control: arm(event, 'control')?.n ?? 0, candidate: arm(event, VARIANT)?.n ?? 0 },
      lift: inf.lift ?? null, ciLow: inf.ci_low ?? null, ciHigh: inf.ci_high ?? null, chance: inf.chance_to_win ?? null }
  })
  const verdict = results?.payload ? decide(metrics, RULE) : 'NO DATA'
  return { experiment: { id: experiment.id, name: experiment.name, hypothesis: experiment.hypothesis, status: experiment.status },
    computedAt: results?.as_of ?? null, metrics, verdict, rule: RULE }
}

/** The readout as Markdown: used for the terminal, the file and the pull request body. */
export function toMarkdown(r) {
  const fmt = { tests_passed: (x) => `${Math.round(x * 100)}%`, agent_turns: (x) => x.toFixed(2), tokens_used: (x) => `${Math.round(x)}` }
  const p = r.metrics[0]
  return [
    `# AgentLab readout: ${r.experiment.name}`, '',
    `Hypothesis: ${r.experiment.hypothesis}`, '',
    `Runs: ${p.n.control} with the current CLAUDE.md, ${p.n.candidate} with the candidate. Computed by Flagsmith at ${r.computedAt}.`, '',
    '| Metric | Current | Candidate | Change | Chance candidate is better |', '|---|---|---|---|---|',
    ...r.metrics.map((m) => `| ${m.label} | ${m.control == null ? '' : fmt[m.event](m.control)} | ${m.candidate == null ? '' : fmt[m.event](m.candidate)} | ${m.lift == null ? '' : pct(m.lift)} | ${m.chance == null ? '' : chance(m.chance)} |`),
    '',
    `Decision rule, written before the runs: ship only with at least ${r.rule.minPerArm} runs per arm, a ${r.rule.chanceToShip * 100}% chance the candidate passes more tests, and tokens rising no more than ${r.rule.maxTokenRise * 100}%.`,
    '', `Verdict: **${r.verdict}**`, '',
  ].join('\n')
}

/**
 * Ships the winner. Callers must have a person's explicit approval first.
 * 1. Completes the Flagsmith experiment, rolling out the candidate through the flag.
 * 2. Opens a pull request that replaces CLAUDE.md, with the readout as its description.
 */
export async function ship(r) {
  if (r.verdict !== 'SHIP CANDIDATE') throw new Error(`the rule does not allow shipping (${r.verdict})`)
  await ensureLogin()
  const steps = []
  const feature = (await all(`/api/v1/projects/${ENV.FLAGSMITH_PROJECT_ID}/features/?search=${FLAG}`)).find((f) => f.name === FLAG)
  const option = feature.multivariate_options.find((o) => o.string_value === VARIANT || o.key === VARIANT)
  if (String(r.experiment.status).toLowerCase() !== 'completed') {
    await api('POST', `${expPath()}/complete/`, { rollout_decision: 'variant', rollout_variant: option.id })
  }
  steps.push(`Flagsmith: experiment #${r.experiment.id} completed, "${VARIANT}" rolled out through ${FLAG}`)

  const md = toMarkdown(r)
  mkdirSync('.work', { recursive: true })
  writeFileSync('.work/readout.md', md)
  const git = (...a) => spawnSync('git', a, { encoding: 'utf8' })
  const branch = `agentlab/ship-claude-md-${r.experiment.id}`
  const start = git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim()
  git('checkout', '-B', branch)
  writeFileSync('CLAUDE.md', readFileSync(`instructions/${VARIANT}.md`, 'utf8'))
  git('add', 'CLAUDE.md')
  git('commit', '-m', `chore: ship the CLAUDE.md that won Flagsmith experiment #${r.experiment.id}`, '-m', md)
  const pushed = git('push', '-u', 'origin', branch)
  let prUrl = null
  if (pushed.status === 0) {
    const pr = spawnSync('gh', ['pr', 'create', '--title', `Ship the CLAUDE.md that won Flagsmith experiment #${r.experiment.id}`, '--body-file', '.work/readout.md', '--head', branch, '--base', start], { encoding: 'utf8' })
    prUrl = pr.status === 0 ? pr.stdout.trim().split('\n').pop() : null
    steps.push(prUrl ? `GitHub: pull request opened, ${prUrl}` : `GitHub: could not open the pull request (${pr.stderr.trim().slice(0, 120)})`)
  } else {
    steps.push('Git: committed on a local branch (no remote to push to)')
  }
  git('checkout', start)
  return { steps, prUrl }
}
