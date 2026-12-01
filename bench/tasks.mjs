// The benchmark: twelve tickets on the `ledger` repo (bench/repo), written the
// way a teammate would file them. Nine add a module (one builds on existing
// code) and three change existing code.
//
// The tickets describe behaviour only. Each acceptance test also checks the
// team's conventions (results instead of exceptions, INVALID_ error codes,
// integer cents, ISO dates, named exports), which live in CLAUDE.md and can
// also be learned by reading the existing code. So the benchmark measures
// whether the agent's instructions carry what a ticket leaves out.
//
// The agent can run the tests (like CI on a pull request): `run_tests` runs the
// repo's own tests and the ticket's acceptance test.

/** Checks every task shares: named exports only, and the function never throws on junk. */
const conventions = (path, fn, junk) => `
import * as __mod from '${path}'
assert.equal(__mod.default, undefined, 'convention: named exports only, no default export')
for (const args of ${junk}) assert.doesNotThrow(() => __mod.${fn}(...args), 'convention: functions never throw')
`

export const TASKS = [
  {
    id: 'duration', kind: 'new', files: ['src/duration.js'],
    ticket: 'Add `parseDuration(text)` in src/duration.js. It turns strings like "1h30m", "45m" or "2h" into a number of minutes.',
    test: `${conventions('./src/duration.js', 'parseDuration', '[[undefined], [null], [42]]')}
import { parseDuration } from './src/duration.js'
assert.deepEqual(parseDuration('1h30m'), { ok: true, value: 90 })
assert.deepEqual(parseDuration('45m'), { ok: true, value: 45 })
assert.deepEqual(parseDuration('2h'), { ok: true, value: 120 })
assert.deepEqual(parseDuration('soon'), { ok: false, error: 'INVALID_DURATION' })`,
  },
  {
    id: 'vat', kind: 'new', files: ['src/vat.js'],
    ticket: 'Add `addVat(amount, ratePercent)` in src/vat.js. It returns the amount with VAT added. Example: 1000 with 18 gives 1180.',
    test: `${conventions('./src/vat.js', 'addVat', '[[undefined, 18], ["x", "y"]]')}
import { addVat } from './src/vat.js'
assert.deepEqual(addVat(1000, 18), { ok: true, value: 1180 })
assert.deepEqual(addVat(999, 5), { ok: true, value: 1049 })
assert.deepEqual(addVat(-5, 18), { ok: false, error: 'INVALID_AMOUNT' })`,
  },
  {
    id: 'days', kind: 'new', files: ['src/days.js'],
    ticket: 'Add `daysBetween(a, b)` in src/days.js. It returns the whole number of days from date a to date b.',
    test: `${conventions('./src/days.js', 'daysBetween', '[[undefined, undefined], [1, 2]]')}
import { daysBetween } from './src/days.js'
assert.deepEqual(daysBetween('2026-11-01', '2026-11-29'), { ok: true, value: 28 })
assert.deepEqual(daysBetween('2026-03-01', '2026-02-27'), { ok: true, value: -2 })
assert.deepEqual(daysBetween('yesterday', '2026-11-29'), { ok: false, error: 'INVALID_DATE' })`,
  },
  {
    id: 'split', kind: 'new', files: ['src/split.js'],
    ticket: 'Add `splitBill(total, people)` in src/split.js. It splits a bill as evenly as possible between people.',
    test: `${conventions('./src/split.js', 'splitBill', '[[undefined, undefined], [100, "two"]]')}
import { splitBill } from './src/split.js'
const r = splitBill(1000, 3)
assert.equal(r.ok, true)
assert.equal(r.value.reduce((a, b) => a + b, 0), 1000)
assert.ok(r.value.every(Number.isInteger), 'convention: money is integer cents')
assert.deepEqual(splitBill(1000, 0), { ok: false, error: 'INVALID_PEOPLE' })`,
  },
  {
    id: 'isodate', kind: 'new', files: ['src/isodate.js'],
    ticket: 'Add `toDateString(input)` in src/isodate.js. It turns a timestamp in milliseconds, or a Date, into a date string.',
    test: `${conventions('./src/isodate.js', 'toDateString', '[[undefined], [{}]]')}
import { toDateString } from './src/isodate.js'
assert.deepEqual(toDateString(Date.UTC(2026, 10, 29, 23, 30)), { ok: true, value: '2026-11-29' })
assert.deepEqual(toDateString(new Date(Date.UTC(2026, 0, 5))), { ok: true, value: '2026-01-05' })
assert.deepEqual(toDateString('banana'), { ok: false, error: 'INVALID_DATE' })`,
  },
  {
    id: 'percent', kind: 'new', files: ['src/percent.js'],
    ticket: 'Add `parsePercent(text)` in src/percent.js. It reads strings like "12.5%" and returns the number.',
    test: `${conventions('./src/percent.js', 'parsePercent', '[[undefined], [12]]')}
import { parsePercent } from './src/percent.js'
assert.deepEqual(parsePercent('12.5%'), { ok: true, value: 12.5 })
assert.deepEqual(parsePercent('100%'), { ok: true, value: 100 })
assert.deepEqual(parsePercent('lots'), { ok: false, error: 'INVALID_PERCENT' })`,
  },
  {
    id: 'due', kind: 'new', files: ['src/due.js'],
    ticket: 'Add `dueDate(issued, netDays)` in src/due.js. Given the date an invoice was issued and its payment terms in days (for example "net 30"), it returns the date payment is due.',
    test: `${conventions('./src/due.js', 'dueDate', '[[undefined, undefined], ["2026-11-01", "thirty"]]')}
import { dueDate } from './src/due.js'
assert.deepEqual(dueDate('2026-11-01', 30), { ok: true, value: '2026-12-01' })
assert.deepEqual(dueDate('2026-12-15', 30), { ok: true, value: '2027-01-14' })
assert.deepEqual(dueDate('soon', 30), { ok: false, error: 'INVALID_DATE' })
assert.deepEqual(dueDate('2026-11-01', -3), { ok: false, error: 'INVALID_DAYS' })`,
  },
  {
    id: 'latefee', kind: 'new', files: ['src/latefee.js'],
    ticket: 'Add `lateFee(amount, daysLate)` in src/latefee.js. The fee is 1.5% of the amount for every started 30 days late. Paying on time costs nothing.',
    test: `${conventions('./src/latefee.js', 'lateFee', '[[undefined, undefined], ["a", "b"]]')}
import { lateFee } from './src/latefee.js'
assert.deepEqual(lateFee(10000, 0), { ok: true, value: 0 })
assert.deepEqual(lateFee(10000, 1), { ok: true, value: 150 })
assert.deepEqual(lateFee(10000, 31), { ok: true, value: 300 })
assert.deepEqual(lateFee(999, 10), { ok: true, value: 15 })
assert.deepEqual(lateFee(-1, 10), { ok: false, error: 'INVALID_AMOUNT' })`,
  },
  {
    id: 'discount', kind: 'change', files: ['src/invoice.js'],
    ticket: 'In src/invoice.js, add `applyDiscount(total, percent)`, which takes a percentage off an invoice total. Keep the existing code working.',
    test: `${conventions('./src/invoice.js', 'applyDiscount', '[[undefined, undefined], [100, "ten"]]')}
import { applyDiscount, invoiceTotal } from './src/invoice.js'
assert.deepEqual(applyDiscount(10000, 10), { ok: true, value: 9000 })
assert.deepEqual(applyDiscount(999, 15), { ok: true, value: 849 })
assert.deepEqual(applyDiscount(10000, 120), { ok: false, error: 'INVALID_PERCENT' })
assert.deepEqual(invoiceTotal([{ unitCents: 100, quantity: 2 }]), { ok: true, value: 200 })`,
  },
  {
    id: 'quantity', kind: 'change', files: ['src/invoice.js'],
    ticket: 'Bug: `invoiceTotal` in src/invoice.js accepts lines with a quantity of 0, a negative quantity, or 1.5. Quantities must be whole numbers of at least 1. Reject the invoice otherwise.',
    test: `${conventions('./src/invoice.js', 'invoiceTotal', '[[undefined], [[null]], [[{ unitCents: 1 }]]]')}
import { invoiceTotal } from './src/invoice.js'
assert.deepEqual(invoiceTotal([{ unitCents: 100, quantity: 2 }]), { ok: true, value: 200 })
assert.deepEqual(invoiceTotal([{ unitCents: 100, quantity: 0 }]), { ok: false, error: 'INVALID_QUANTITY' })
assert.deepEqual(invoiceTotal([{ unitCents: 100, quantity: -1 }]), { ok: false, error: 'INVALID_QUANTITY' })
assert.deepEqual(invoiceTotal([{ unitCents: 100, quantity: 1.5 }]), { ok: false, error: 'INVALID_QUANTITY' })`,
  },
  {
    id: 'parsemoney', kind: 'change', files: ['src/money.js'],
    ticket: 'In src/money.js, add `parseMoney(text)` that understands amounts as customers type them: "$12.34", "12.34 USD", "₹5". Keep the existing code working.',
    test: `${conventions('./src/money.js', 'parseMoney', '[[undefined], [12]]')}
import { parseMoney, toCents } from './src/money.js'
assert.deepEqual(parseMoney('$12.34'), { ok: true, value: 1234 })
assert.deepEqual(parseMoney('12.34 USD'), { ok: true, value: 1234 })
assert.deepEqual(parseMoney('₹5'), { ok: true, value: 500 })
assert.deepEqual(parseMoney('twelve'), { ok: false, error: 'INVALID_AMOUNT' })
assert.deepEqual(toCents('1.5'), { ok: true, value: 150 })`,
  },
  {
    id: 'tax', kind: 'new', files: ['src/tax.js'],
    ticket: 'Add `taxSummary(lines, ratePercent)` in src/tax.js. For invoice lines (the same shape `invoiceTotal` takes) it returns the net amount, the tax and the gross amount.',
    test: `${conventions('./src/tax.js', 'taxSummary', '[[undefined, undefined], [[], "x"]]')}
import { taxSummary } from './src/tax.js'
const lines = [{ unitCents: 1000, quantity: 3 }, { unitCents: 999, quantity: 1 }]
assert.deepEqual(taxSummary(lines, 18), { ok: true, value: { net: 3999, tax: 720, gross: 4719 } })
assert.deepEqual(taxSummary(lines, -1), { ok: false, error: 'INVALID_RATE' })
assert.deepEqual(taxSummary('nope', 18), { ok: false, error: 'INVALID_LINES' })`,
  },
]
