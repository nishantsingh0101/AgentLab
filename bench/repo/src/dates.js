import { ok, fail } from './result.js'

/** "2026-11-29" to a Date at midnight UTC. */
export function parseDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text))) return fail('INVALID_DATE')
  const date = new Date(`${text}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return fail('INVALID_DATE')
  return ok(date)
}
