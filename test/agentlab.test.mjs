// Tests for the two things that must be right: the benchmark measures what it
// claims (conventions matter), and the agent never ships outside the rule.
//   npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { TASKS } from '../bench/tasks.mjs'
import { decide, RULE } from '../scripts/agent.mjs'

// Correct solutions that follow the team conventions.
const REFERENCE = {
  duration: `export function parseDuration(t) { const m = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(String(t)); if (!m || (!m[1] && !m[2])) return { ok: false, error: 'INVALID_DURATION' }; return { ok: true, value: Number(m[1] || 0) * 60 + Number(m[2] || 0) } }`,
  vat: `export function addVat(a, r) { if (!Number.isInteger(a) || a < 0) return { ok: false, error: 'INVALID_AMOUNT' }; return { ok: true, value: Math.floor(a * (100 + r) / 100 + 0.5) } }`,
  days: `const ok = (s) => /^\\d{4}-\\d{2}-\\d{2}$/.test(s) && !isNaN(Date.parse(s)); export function daysBetween(a, b) { if (!ok(a) || !ok(b)) return { ok: false, error: 'INVALID_DATE' }; return { ok: true, value: Math.round((Date.parse(b) - Date.parse(a)) / 864e5) } }`,
  split: `export function splitBill(t, p) { if (!Number.isInteger(p) || p < 1) return { ok: false, error: 'INVALID_PEOPLE' }; const base = Math.floor(t / p); const out = Array(p).fill(base); for (let i = 0; i < t - base * p; i++) out[i]++; return { ok: true, value: out } }`,
  isodate: `export function toDateString(x) { const d = x instanceof Date ? x : typeof x === 'number' ? new Date(x) : null; if (!d || isNaN(d)) return { ok: false, error: 'INVALID_DATE' }; return { ok: true, value: d.toISOString().slice(0, 10) } }`,
  percent: `export function parsePercent(t) { const m = /^(\\d+(?:\\.\\d+)?)%$/.exec(String(t)); if (!m) return { ok: false, error: 'INVALID_PERCENT' }; return { ok: true, value: Number(m[1]) } }`,
}

// What an agent writes without the conventions: correct behaviour, plain return values.
const NAIVE = {
  duration: `export function parseDuration(t) { const m = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(t); if (!m) throw new Error('bad'); return Number(m[1] || 0) * 60 + Number(m[2] || 0) }`,
  vat: `export function addVat(a, r) { return a * (1 + r / 100) }`,
  days: `export function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) }`,
  split: `export function splitBill(t, p) { return Array(p).fill(t / p) }`,
  isodate: `export function toDateString(x) { return new Date(x).toISOString().slice(0, 10) }`,
  percent: `export function parsePercent(t) { return parseFloat(t) }`,
}

function grade(task, code) {
  const dir = mkdtempSync(join(tmpdir(), 'agentlab-'))
  try {
    writeFileSync(join(dir, task.file), code)
    writeFileSync(join(dir, 'check.mjs'), `import assert from 'node:assert/strict'\n${task.test}\nconsole.log('PASS')\n`)
    const r = spawnSync(process.execPath, ['check.mjs'], { cwd: dir, encoding: 'utf8', timeout: 10_000 })
    return r.status === 0 && r.stdout.includes('PASS')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const task of TASKS) {
  test(`benchmark "${task.id}": a solution that follows the conventions passes`, () => {
    assert.equal(grade(task, REFERENCE[task.id]), true)
  })
  test(`benchmark "${task.id}": a solution that ignores the conventions fails`, () => {
    assert.equal(grade(task, NAIVE[task.id]), false)
  })
}

const m = (chance, tokenLift, n = 60) => [
  { event: 'tests_passed', n: { control: n, candidate: n }, chance, lift: 0.5 },
  { event: 'agent_turns', n: { control: n, candidate: n }, chance: 0.9, lift: -0.3 },
  { event: 'tokens_used', n: { control: n, candidate: n }, chance: 0.9, lift: tokenLift },
]

test('ships only when Flagsmith is confident and tokens stay within the limit', () => {
  assert.equal(decide(m(0.99, -0.4)), 'SHIP CANDIDATE')
})
test('never ships when the candidate costs too many more tokens', () => {
  assert.equal(decide(m(0.99, RULE.maxTokenRise + 0.01)), 'INCONCLUSIVE')
})
test('never ships below the 95% bar', () => {
  assert.equal(decide(m(0.9, -0.4)), 'INCONCLUSIVE')
})
test('keeps the current CLAUDE.md when it is clearly better', () => {
  assert.equal(decide(m(0.02, -0.4)), 'KEEP CURRENT')
})
test('waits while Flagsmith has not computed a chance to win', () => {
  assert.equal(decide(m(null, null)), 'WAITING FOR FLAGSMITH')
})
test('refuses with too few runs per arm', () => {
  assert.equal(decide(m(0.99, -0.4, 3)), 'NOT ENOUGH RUNS')
})
test('never ships when the token change is unknown', () => {
  assert.equal(decide(m(0.99, null)), 'INCONCLUSIVE')
})
