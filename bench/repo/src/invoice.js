import { ok, fail } from './result.js'

/** Total of the invoice lines, in cents. A line is { description, unitCents, quantity }. */
export function invoiceTotal(lines) {
  if (!Array.isArray(lines)) return fail('INVALID_LINES')
  let total = 0
  for (const line of lines) {
    if (!Number.isInteger(line?.unitCents) || line.unitCents < 0) return fail('INVALID_AMOUNT')
    total += line.unitCents * line.quantity
  }
  return ok(total)
}
