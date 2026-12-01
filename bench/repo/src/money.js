import { ok, fail } from './result.js'

/** "12.34" or "12" to a number of cents (1234 or 1200). */
export function toCents(text) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).trim())
  if (!match) return fail('INVALID_AMOUNT')
  return ok(Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')))
}

/** 1234 cents to "12.34". */
export function formatCents(cents) {
  if (!Number.isInteger(cents) || cents < 0) return fail('INVALID_AMOUNT')
  return ok(`${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`)
}
