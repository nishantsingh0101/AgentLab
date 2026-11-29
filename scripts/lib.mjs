// Shared settings and the Flagsmith Admin API client.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

export const FLAG = 'agent_instructions'
export const CONTROL = 'control'
export const VARIANT = 'candidate'

// event -> [label, aggregation, direction of good, expected direction for the experiment]
export const METRICS = {
  tests_passed: ['Tests passed', 'mean', 'up', 'not_decrease'],
  agent_turns: ['Agent turns', 'mean', 'down', 'not_increase'],
  tokens_used: ['Tokens used', 'mean', 'down', 'not_increase'],
}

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

let token = ''
/** Logs in to the self-hosted Flagsmith admin with the instance's admin account. */
export async function login() {
  const email = process.env.FLAGSMITH_EMAIL || ENV.FLAGSMITH_EMAIL
  const password = process.env.FLAGSMITH_PASSWORD || ENV.FLAGSMITH_PASSWORD
  if (!email || !password) throw new Error('Set FLAGSMITH_EMAIL and FLAGSMITH_PASSWORD in .env (your self-hosted Flagsmith admin login).')
  token = (await api('POST', '/api/v1/auth/login/', { email, password })).key
}

export async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Token ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

export async function all(path) {
  const first = await api('GET', path)
  if (Array.isArray(first)) return first
  const items = [...(first.results ?? [])]
  let next = first.next
  while (next) {
    const page = await api('GET', next.replace(BASE, ''))
    items.push(...(page.results ?? []))
    next = page.next
  }
  return items
}
