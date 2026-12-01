// Solutions used only by the tests, to prove the benchmark is fair:
// REFERENCE follows the team conventions and must pass every ticket;
// NAIVE gets the behaviour right but ignores the conventions, and must fail.
// Each solution is a map of file path to full file contents.

const R = "import { ok, fail } from './result.js'\n"

const INVOICE_TOTAL = `export function invoiceTotal(lines) {
  if (!Array.isArray(lines)) return fail('INVALID_LINES')
  let total = 0
  for (const line of lines) {
    if (!Number.isInteger(line?.unitCents) || line.unitCents < 0) return fail('INVALID_AMOUNT')
    total += line.unitCents * line.quantity
  }
  return ok(total)
}`

const MONEY = `export function toCents(text) {
  const match = /^(\\d+)(?:\\.(\\d{1,2}))?$/.exec(String(text).trim())
  if (!match) return fail('INVALID_AMOUNT')
  return ok(Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')))
}
export function formatCents(cents) {
  if (!Number.isInteger(cents) || cents < 0) return fail('INVALID_AMOUNT')
  return ok(\`\${Math.floor(cents / 100)}.\${String(cents % 100).padStart(2, '0')}\`)
}`

export const REFERENCE = {
  duration: { 'src/duration.js': `${R}export function parseDuration(t) { const m = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(String(t)); if (!m || (!m[1] && !m[2])) return fail('INVALID_DURATION'); return ok(Number(m[1] || 0) * 60 + Number(m[2] || 0)) }` },
  vat: { 'src/vat.js': `${R}export function addVat(a, r) { if (!Number.isInteger(a) || a < 0) return fail('INVALID_AMOUNT'); if (typeof r !== 'number' || r < 0) return fail('INVALID_RATE'); return ok(Math.floor(a * (100 + r) / 100 + 0.5)) }` },
  days: { 'src/days.js': `${R}import { parseDate } from './dates.js'\nexport function daysBetween(a, b) { const x = parseDate(a); const y = parseDate(b); if (!x.ok || !y.ok) return fail('INVALID_DATE'); return ok(Math.round((y.value - x.value) / 864e5)) }` },
  split: { 'src/split.js': `${R}export function splitBill(t, p) { if (!Number.isInteger(t) || !Number.isInteger(p) || p < 1) return fail('INVALID_PEOPLE'); const base = Math.floor(t / p); const out = Array(p).fill(base); for (let i = 0; i < t - base * p; i++) out[i]++; return ok(out) }` },
  isodate: { 'src/isodate.js': `${R}export function toDateString(x) { const d = x instanceof Date ? x : typeof x === 'number' ? new Date(x) : null; if (!d || isNaN(d)) return fail('INVALID_DATE'); return ok(d.toISOString().slice(0, 10)) }` },
  percent: { 'src/percent.js': `${R}export function parsePercent(t) { const m = /^(\\d+(?:\\.\\d+)?)%$/.exec(String(t)); if (!m) return fail('INVALID_PERCENT'); return ok(Number(m[1])) }` },
  due: { 'src/due.js': `${R}import { parseDate } from './dates.js'\nexport function dueDate(issued, days) { const d = parseDate(issued); if (!d.ok) return fail('INVALID_DATE'); if (!Number.isInteger(days) || days < 0) return fail('INVALID_DAYS'); return ok(new Date(d.value.getTime() + days * 864e5).toISOString().slice(0, 10)) }` },
  latefee: { 'src/latefee.js': `${R}export function lateFee(a, days) { if (!Number.isInteger(a) || a < 0) return fail('INVALID_AMOUNT'); if (!Number.isInteger(days) || days < 0) return fail('INVALID_DAYS'); const periods = Math.ceil(days / 30); return ok(Math.floor((a * 15 * periods + 500) / 1000)) }` },
  discount: { 'src/invoice.js': `${R}${INVOICE_TOTAL}\nexport function applyDiscount(total, percent) { if (!Number.isInteger(total) || total < 0) return fail('INVALID_AMOUNT'); if (typeof percent !== 'number' || percent < 0 || percent > 100) return fail('INVALID_PERCENT'); return ok(Math.floor(total * (100 - percent) / 100 + 0.5)) }` },
  quantity: { 'src/invoice.js': `${R}export function invoiceTotal(lines) {
  if (!Array.isArray(lines)) return fail('INVALID_LINES')
  let total = 0
  for (const line of lines) {
    if (!Number.isInteger(line?.unitCents) || line.unitCents < 0) return fail('INVALID_AMOUNT')
    if (!Number.isInteger(line.quantity) || line.quantity < 1) return fail('INVALID_QUANTITY')
    total += line.unitCents * line.quantity
  }
  return ok(total)
}` },
  parsemoney: { 'src/money.js': `${R}${MONEY}\nexport function parseMoney(text) { if (typeof text !== 'string') return fail('INVALID_AMOUNT'); return toCents(text.replace(/^[$₹€£]\\s*/, '').replace(/\\s*[A-Z]{3}$/, '')) }` },
  tax: { 'src/tax.js': `${R}import { invoiceTotal } from './invoice.js'\nexport function taxSummary(lines, rate) { const net = invoiceTotal(lines); if (!net.ok) return net; if (typeof rate !== 'number' || rate < 0) return fail('INVALID_RATE'); const tax = Math.floor(net.value * rate / 100 + 0.5); return ok({ net: net.value, tax, gross: net.value + tax }) }` },
}

// Plausible code from an agent that never learned the conventions.
export const NAIVE = {
  duration: { 'src/duration.js': `export function parseDuration(t) { const m = /^(?:(\\d+)h)?(?:(\\d+)m)?$/.exec(t); if (!m) throw new Error('bad duration'); return Number(m[1] || 0) * 60 + Number(m[2] || 0) }` },
  vat: { 'src/vat.js': `export function addVat(a, r) { return a * (1 + r / 100) }` },
  days: { 'src/days.js': `export function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) }` },
  split: { 'src/split.js': `export function splitBill(t, p) { return Array(p).fill(t / p) }` },
  isodate: { 'src/isodate.js': `export default function toDateString(x) { return new Date(x).toISOString().slice(0, 10) }\nexport { toDateString }` },
  percent: { 'src/percent.js': `export function parsePercent(t) { return parseFloat(t) }` },
  due: { 'src/due.js': `export function dueDate(issued, days) { const d = new Date(issued); d.setDate(d.getDate() + days); return d }` },
  latefee: { 'src/latefee.js': `export function lateFee(a, days) { return a * 0.015 * Math.ceil(days / 30) }` },
  discount: { 'src/invoice.js': `${R}${INVOICE_TOTAL}\nexport function applyDiscount(total, percent) { if (percent > 100) throw new RangeError('percent must be at most 100'); return total * (1 - percent / 100) }` },
  quantity: { 'src/invoice.js': `${R}export function invoiceTotal(lines) {
  if (!Array.isArray(lines)) return fail('INVALID_LINES')
  let total = 0
  for (const line of lines) {
    if (line.quantity < 1 || !Number.isInteger(line.quantity)) throw new Error('Invalid quantity')
    total += line.unitCents * line.quantity
  }
  return ok(total)
}` },
  parsemoney: { 'src/money.js': `${R}${MONEY}\nexport function parseMoney(text) { const n = parseFloat(String(text).replace(/[^0-9.]/g, '')); if (isNaN(n)) return null; return n }` },
  tax: { 'src/tax.js': `import { invoiceTotal } from './invoice.js'\nexport function taxSummary(lines, rate) { const net = invoiceTotal(lines).value; const tax = net * rate / 100; return { net, tax, gross: net + tax } }` },
}
