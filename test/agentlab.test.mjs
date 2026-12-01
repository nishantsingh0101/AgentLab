// Tests for the things that must be right: the benchmark measures what it
// claims (conventions matter), the agent's tools stay inside their repo, and
// the decision rule never ships outside its limits.
//   npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { TASKS } from '../bench/tasks.mjs'
import { prepare, grade } from '../bench/grade.mjs'
import { decide, RULE, harnessCounts } from '../scripts/agent.mjs'
import { STUDIES, CONTROL } from '../scripts/lib.mjs'
import { REFERENCE, NAIVE } from './solutions.mjs'

/** Grades a solution on a fresh copy of the ledger repo. */
function gradeSolution(task, files) {
  const dir = mkdtempSync(join(tmpdir(), 'agentlab-'))
  try {
    prepare(dir, '# CLAUDE.md')
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), content)
    }
    return grade(dir, task)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('the benchmark has twelve tickets, each with a reference and a naive solution', () => {
  assert.equal(TASKS.length, 12)
  for (const t of TASKS) {
    assert.ok(REFERENCE[t.id], `reference for ${t.id}`)
    assert.ok(NAIVE[t.id], `naive solution for ${t.id}`)
  }
})

test('the untouched repo passes its own tests and fails every acceptance test', () => {
  for (const t of TASKS) {
    const g = gradeSolution(t, {})
    assert.match(g.output, /repo tests: pass/)
    assert.equal(g.pass, false, t.id)
  }
})

for (const task of TASKS) {
  test(`ticket "${task.id}": a solution that follows the conventions passes`, () => {
    const g = gradeSolution(task, REFERENCE[task.id])
    assert.equal(g.pass, true, g.output)
  })
  test(`ticket "${task.id}": a solution that ignores the conventions fails`, () => {
    assert.equal(gradeSolution(task, NAIVE[task.id]).pass, false)
  })
}

test('the acceptance test never stays in the repo after grading', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentlab-'))
  try {
    prepare(dir, '# CLAUDE.md')
    grade(dir, TASKS[0])
    assert.equal(existsSync(join(dir, 'acceptance.check.mjs')), false)
    assert.equal(readFileSync(join(dir, 'CLAUDE.md'), 'utf8'), '# CLAUDE.md')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every study points at instruction files that exist', () => {
  for (const s of Object.values(STUDIES)) {
    assert.ok(existsSync(`instructions/${CONTROL}.md`))
    assert.ok(existsSync(`instructions/${s.candidate}.md`), s.candidate)
  }
})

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
test('refuses with fewer than 50 runs per arm', () => {
  assert.equal(decide(m(0.99, -0.4, RULE.minPerArm - 1)), 'NOT ENOUGH RUNS')
})
test('never ships when the token change is unknown', () => {
  assert.equal(decide(m(0.99, null)), 'INCONCLUSIVE')
})
test("never ships when Flagsmith's counts do not match the harness log", () => {
  assert.equal(decide(m(0.99, -0.4), RULE, { control: 60, candidate: 61 }), 'DATA MISMATCH')
  assert.equal(decide(m(0.99, -0.4), RULE, { control: 60, candidate: 60 }), 'SHIP CANDIDATE')
})

test('the harness count only includes runs of the same study and experiment', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentlab-'))
  const file = join(dir, 'runs.jsonl')
  try {
    writeFileSync(file, [
      { study: 'conventions', experiment: 7, arm: 'control' },
      { study: 'conventions', experiment: 7, arm: 'candidate' },
      { study: 'conventions', experiment: 6, arm: 'control' },
      { study: 'rulebook', experiment: 7, arm: 'control' },
    ].map((r) => JSON.stringify(r)).join('\n'))
    assert.deepEqual(harnessCounts({ id: 'conventions', experimentId: '7' }, file), { control: 1, candidate: 1 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the agent's tools never read or write outside its copy of the repo", async () => {
  const { runTool } = await import('../scripts/coder.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'agentlab-'))
  try {
    prepare(dir, '# CLAUDE.md')
    assert.match(runTool(dir, TASKS[0], 'write_file', { path: '../escape.js', content: 'x' }), /Refused/)
    assert.equal(existsSync(join(dir, '..', 'escape.js')), false)
    assert.match(runTool(dir, TASKS[0], 'read_file', { path: '../../etc/passwd' }), /No such file/)
    assert.match(runTool(dir, TASKS[0], 'read_file', { path: 'src' }), /is a directory/)
    assert.match(runTool(dir, TASKS[0], 'write_file', { path: 'src/new.js', content: 'export const a = 1\n' }), /Wrote/)
    assert.match(runTool(dir, TASKS[0], 'list_files', {}), /src\/new\.js/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
