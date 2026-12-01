// Shared settings: the studies, the metrics, and the Flagsmith Admin API.
// Every Admin API call goes through the official Flagsmith CLI (`flagsmith api`),
// authenticated with an organisation API key that setup creates once.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export const CONTROL = 'control'
/** The Flagsmith variation key every study uses for its candidate CLAUDE.md. */
export const VARIANT = 'candidate'
/** The agent's budget per ticket, fixed in PREREGISTRATION.md. */
export const MAX_TURNS = 8

// event -> [label, aggregation, direction of good, expected direction for the experiment]
export const METRICS = {
  tests_passed: ['Tests passed', 'mean', 'up', 'not_decrease'],
  agent_turns: ['Agent turns', 'mean', 'down', 'not_increase'],
  tokens_used: ['Tokens used', 'mean', 'down', 'not_increase'],
}

/**
 * The studies, as registered in PREREGISTRATION.md. Each one is its own flag and
 * Flagsmith experiment, so they can run side by side. `candidate` names the file
 * in instructions/ that the candidate arm gets; control always gets control.md.
 */
export const STUDIES = {
  conventions: {
    flag: 'claude_md_conventions', candidate: 'candidate', model: 'qwen/qwen3.8-27b',
    name: 'CLAUDE.md + team conventions (Qwen 3.8 27B)',
    hypothesis: 'Adding the five team conventions to CLAUDE.md makes the coding agent pass more tickets within 8 turns, in fewer turns, without a large rise in tokens.',
  },
  replication: {
    flag: 'claude_md_conventions_replication', candidate: 'candidate', model: 'openai/gpt-oss-120b',
    name: 'Replication: CLAUDE.md + team conventions (GPT-OSS 120B)',
    hypothesis: 'The conventions result holds on a different model: more tickets passed within 8 turns, fewer turns, no large rise in tokens.',
  },
  rulebook: {
    flag: 'claude_md_rulebook', candidate: 'rulebook', model: 'openai/gpt-oss-20b',
    name: 'CLAUDE.md + a 30-rule engineering rulebook (GPT-OSS 20B)',
    hypothesis: 'A thorough 30-rule engineering rulebook in CLAUDE.md makes the coding agent pass more tickets within 8 turns, without a large rise in tokens.',
  },
  // Not part of the pre-registered studies: the one the GitHub Action runs on a pull
  // request, with the base branch's CLAUDE.md as control and the PR's as candidate.
  pr: {
    flag: 'claude_md_pull_request', candidate: 'candidate', model: process.env.AGENTLAB_MODEL || 'qwen/qwen3.8-27b',
    name: "This pull request's CLAUDE.md vs the base branch",
    hypothesis: "The pull request's CLAUDE.md makes the coding agent pass more tickets within 8 turns, without a large rise in tokens.",
  },
}

/** The studies `npm run setup` and `npm run run:all` cover by default: the pre-registered ones. */
export const REGISTERED = ['conventions', 'replication', 'rulebook']

export function readEnv(path = '.env') {
  if (!existsSync(path)) return {}
  return Object.fromEntries([...readFileSync(path, 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)].map((m) => [m[1], (m[2] ?? '').trim()]))
}

export function writeEnv(values, path = '.env') {
  let text = existsSync(path) ? readFileSync(path, 'utf8') : ''
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v}`
    text = new RegExp(`^${k}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${k}=.*$`, 'm'), line) : `${text.trimEnd()}\n${line}\n`
  }
  writeFileSync(path, text.trimStart())
}

export const ENV = readEnv()
export const BASE = (process.env.FLAGSMITH_URL || ENV.FLAGSMITH_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

const experimentKey = (id) => `FLAGSMITH_EXPERIMENT_${id.toUpperCase()}`

/** The study to work on: `--study <id>`, then AGENTLAB_STUDY, then "conventions". */
export function currentStudy(argv = process.argv) {
  const i = argv.indexOf('--study')
  const id = (i >= 0 ? argv[i + 1] : null) || process.env.AGENTLAB_STUDY || ENV.AGENTLAB_STUDY || 'conventions'
  if (!STUDIES[id]) throw new Error(`Unknown study "${id}". Studies: ${Object.keys(STUDIES).join(', ')}`)
  return { id, ...STUDIES[id], experimentId: readEnv()[experimentKey(id)] ?? ENV[experimentKey(id)] }
}

export function saveExperimentId(studyId, experimentId) {
  writeEnv({ [experimentKey(studyId)]: String(experimentId) })
}

// The CLI ships as a native binary in a platform package; call it directly so its exit code is kept.
const BINARIES = {
  win32_x64: ['@flagsmith/cli_windows_amd64', 'flagsmith.exe'], win32_arm64: ['@flagsmith/cli_windows_arm64', 'flagsmith.exe'],
  linux_x64: ['@flagsmith/cli_linux_amd64', 'flagsmith'], linux_arm64: ['@flagsmith/cli_linux_arm64', 'flagsmith'],
  darwin_x64: ['@flagsmith/cli_darwin_amd64', 'flagsmith'], darwin_arm64: ['@flagsmith/cli_darwin_arm64', 'flagsmith'],
}
const require = createRequire(import.meta.url)
function cliPath() {
  const entry = BINARIES[`${process.platform}_${process.arch}`]
  if (!entry) throw new Error(`The Flagsmith CLI has no build for ${process.platform} ${process.arch}`)
  return join(dirname(require.resolve(`${entry[0]}/package.json`)), entry[1])
}

/** The CLI reads a self-hosted key from FLAGSMITH_API_KEY_<host_port>, for example FLAGSMITH_API_KEY_127_0_0_1_8000. */
function keyEnvName(base) {
  const host = new URL(base).host.replace(/-/g, '--').replace(/[.:]/g, '_')
  return `FLAGSMITH_API_KEY_${host}`
}

/** Runs the Flagsmith CLI and returns its stdout. Throws with the CLI's own message on failure. */
export function flagsmith(args, input) {
  const key = process.env.FLAGSMITH_ADMIN_API_KEY || readEnv().FLAGSMITH_ADMIN_API_KEY || ENV.FLAGSMITH_ADMIN_API_KEY
  if (!key) throw new Error('No FLAGSMITH_ADMIN_API_KEY in .env. Run `npm run setup` first.')
  const r = spawnSync(cliPath(), ['--api-url', BASE, '--no-input', ...args], {
    input, encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, FLAGSMITH_API_KEY: key, [keyEnvName(BASE)]: key },
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`flagsmith ${args.slice(0, 3).join(' ')}: ${(r.stderr || r.stdout).trim().slice(0, 300)}`)
  return r.stdout
}

/** One Admin API call through `flagsmith api`. */
export async function api(method, path, body) {
  const args = ['api', path.replace(/^\/+/, ''), '-X', method, ...(body === undefined ? [] : ['--input', '-'])]
  const out = flagsmith(args, body === undefined ? undefined : JSON.stringify(body)).trim()
  return out ? JSON.parse(out) : null
}

/** Every item of a paginated list. */
export async function all(path) {
  const first = await api('GET', path)
  if (Array.isArray(first)) return first
  const items = [...(first?.results ?? [])]
  let next = first?.next
  while (next) {
    const page = await api('GET', next.replace(/^https?:\/\/[^/]+/, ''))
    items.push(...(page.results ?? []))
    next = page.next
  }
  return items
}

/**
 * Setup only: logs in with the self-hosted admin account (the one step the CLI
 * cannot do headlessly) and returns a session token for creating the API key.
 */
export async function adminToken() {
  const email = process.env.FLAGSMITH_EMAIL || ENV.FLAGSMITH_EMAIL
  const password = process.env.FLAGSMITH_PASSWORD || ENV.FLAGSMITH_PASSWORD
  if (!email || !password) throw new Error('Set FLAGSMITH_EMAIL and FLAGSMITH_PASSWORD in .env (your self-hosted Flagsmith admin login).')
  const res = await fetch(`${BASE}/api/v1/auth/login/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
  if (!res.ok) throw new Error(`Flagsmith login failed (${res.status}). Check FLAGSMITH_EMAIL and FLAGSMITH_PASSWORD.`)
  return (await res.json()).key
}
