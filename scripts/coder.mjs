// The coding agent under test: a tool-using agent loop, the same shape as
// Claude Code or Codex in headless mode. The repo's CLAUDE.md is loaded into
// its context, it gets a ticket, and it works with four tools until it calls
// finish or runs out of turns:
//   list_files, read_file, write_file, run_tests (the repo tests plus the
//   ticket's acceptance test, like CI on a pull request).
// It never sees the grader's code, and it only touches its own copy of the repo.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, resolve, relative, dirname, sep } from 'node:path'
import { grade } from '../bench/grade.mjs'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const MAX_FILE_CHARS = 6000
const REQUEST_TIMEOUT_MS = 90_000
const MAX_ATTEMPTS = 60
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const fn = (name, description, properties = {}, required = []) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } })

export const TOOLS = [
  fn('list_files', 'List every file in the repository.'),
  fn('read_file', 'Read a file.', { path: { type: 'string', description: 'Path from the repository root, like src/money.js' } }, ['path']),
  fn('write_file', 'Create or replace a file with the full new contents.', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
  fn('run_tests', "Run the repository's tests and the acceptance test for this ticket, like CI on a pull request."),
  fn('finish', 'Call when the ticket is done.', { summary: { type: 'string' } }),
]

/** Keeps every path inside the run's copy of the repo. */
function inside(dir, path) {
  const full = resolve(dir, String(path ?? ''))
  const rel = relative(dir, full)
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) return null
  return full
}

function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.git')) return []
    const full = join(dir, name)
    return statSync(full).isDirectory() ? listFiles(full, base) : [relative(base, full).split(sep).join('/')]
  })
}

/** Runs one tool call and returns its text result. */
export function runTool(dir, task, name, args) {
  if (name === 'list_files') return listFiles(dir).join('\n')
  if (name === 'read_file') {
    const full = inside(dir, args.path)
    if (!full || !existsSync(full)) return `No such file: ${args.path}`
    if (!statSync(full).isFile()) return `${args.path} is a directory. Use list_files to see what is in it.`
    return readFileSync(full, 'utf8').slice(0, MAX_FILE_CHARS)
  }
  if (name === 'write_file') {
    const full = inside(dir, args.path)
    if (!full) return `Refused: ${args.path} is outside the repository`
    if (typeof args.content !== 'string') return 'Refused: content must be a string'
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, args.content)
    return `Wrote ${args.path} (${args.content.length} characters)`
  }
  if (name === 'run_tests') return grade(dir, task).output
  if (name === 'finish') return 'Finished.'
  return `Unknown tool: ${name}`
}

/** One model call, patient with free-tier rate limits. Returns { message, tokens } or { malformed }. */
async function call(env, model, messages) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res
    try {
      res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: JSON.stringify({
          model, messages, tools: TOOLS, tool_choice: 'auto', temperature: 0.2, max_tokens: 2500,
          ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      await wait(5000)
      continue
    }
    if (res.status === 429 || res.status >= 500) {
      const after = Number(res.headers.get('retry-after') || 8)
      await wait(after * 1000 + 500 + Math.random() * 3000)
      continue
    }
    const text = await res.text()
    // A tool call the model wrote badly is the model's mistake: it costs a turn, not the run.
    if (res.status === 400 && /tool_use_failed|failed_generation|tool call validation/i.test(text)) return { malformed: true }
    if (!res.ok) throw new Error(`model ${res.status} ${text.slice(0, 200)}`)
    let data
    try { data = JSON.parse(text) } catch { await wait(3000); continue }
    return { message: data.choices?.[0]?.message ?? {}, tokens: data.usage?.total_tokens ?? 0 }
  }
  throw new Error('the model kept rate limiting')
}

const parseArgs = (raw) => { try { return JSON.parse(raw || '{}') } catch { return null } }

/**
 * Works one ticket in `dir` (already prepared with CLAUDE.md) and grades the result.
 * Returns { pass, turns, tokens, toolCalls }.
 */
export async function solve({ env, model, instructions, task, dir, maxTurns }) {
  const messages = [
    { role: 'system', content: `You are a coding agent working in a JavaScript repository. Work only through the tools. This is the repository's CLAUDE.md:\n\n${instructions}` },
    { role: 'user', content: `Ticket: ${task.ticket}` },
  ]
  let tokens = 0
  let toolCalls = 0
  let turns = 0
  let finished = false
  while (turns < maxTurns && !finished) {
    turns++
    let reply
    try {
      reply = await call(env, model, messages)
    } catch (e) {
      // Pre-registered: an infrastructure failure counts as a failed run, with what it used so far.
      return { pass: false, turns, tokens, toolCalls, error: String(e.message).slice(0, 200) }
    }
    if (reply.malformed) {
      messages.push({ role: 'user', content: 'Your last tool call could not be parsed. Call a tool again with valid JSON arguments.' })
      continue
    }
    tokens += reply.tokens
    const calls = reply.message.tool_calls ?? []
    messages.push({ role: 'assistant', content: reply.message.content ?? '', ...(calls.length ? { tool_calls: calls } : {}) })
    if (calls.length === 0) break
    for (const c of calls) {
      toolCalls++
      const args = parseArgs(c.function?.arguments)
      const result = args === null ? 'Arguments were not valid JSON.' : runTool(dir, task, c.function?.name, args)
      if (c.function?.name === 'finish') finished = true
      messages.push({ role: 'tool', tool_call_id: c.id, content: result })
    }
  }
  return { pass: grade(dir, task).pass, turns, tokens, toolCalls }
}
