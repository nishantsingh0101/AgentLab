// Prepares a fresh copy of the ledger repo for one run, and grades it like CI:
// the repo's own tests must still pass, and so must the ticket's acceptance test.
import { cpSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), 'repo')
const CHECK = 'acceptance.check.mjs'
const TIMEOUT_MS = 15_000

/** A fresh copy of bench/repo in `dir`, with the run's CLAUDE.md at its root. */
export function prepare(dir, instructions) {
  cpSync(REPO, dir, { recursive: true })
  writeFileSync(join(dir, 'CLAUDE.md'), instructions)
}

const node = (dir, args) => spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: TIMEOUT_MS })
// The part of a failure a developer reads: the assertion and the values, without stack frames.
const tail = (text, lines) => text.split('\n')
  .filter((l) => l.trim() && !/^\s+at /.test(l) && !/^Node\.js v/.test(l) && !/^\s*\^\s*$/.test(l))
  .slice(-lines).join('\n')

/** Runs the repo tests and the acceptance test. The acceptance file exists only while it runs. */
export function grade(dir, task) {
  const suite = node(dir, ['--test'])
  writeFileSync(join(dir, CHECK), `import assert from 'node:assert/strict'\n${task.test}\nconsole.log('ACCEPTED')\n`)
  const acceptance = node(dir, [CHECK])
  rmSync(join(dir, CHECK), { force: true })
  const suitePass = suite.status === 0
  const acceptancePass = acceptance.status === 0 && acceptance.stdout.includes('ACCEPTED')
  const output = [
    `repo tests: ${suitePass ? 'pass' : 'FAIL'}`,
    ...(suitePass ? [] : [tail(`${suite.stdout}\n${suite.stderr}`, 25)]),
    `acceptance test for this ticket: ${acceptancePass ? 'pass' : 'FAIL'}`,
    ...(acceptancePass ? [] : [tail(`${acceptance.stdout}\n${acceptance.stderr}`, 20)]),
  ].join('\n')
  return { pass: suitePass && acceptancePass, output }
}
