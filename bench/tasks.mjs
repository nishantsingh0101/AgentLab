// The benchmark: six small tickets, written the way a teammate would file them.
// The tickets describe behaviour only. The tests also check the team's
// conventions, which live in CLAUDE.md, so they measure whether the agent's
// instructions carry the knowledge a ticket leaves out.

export const TASKS = [
  {
    id: 'duration',
    file: 'duration.mjs',
    ticket: 'Write `parseDuration(text)` that turns strings like "1h30m", "45m" or "2h" into a number of minutes.',
    test: `
import { parseDuration } from './duration.mjs'
assert.deepEqual(parseDuration('1h30m'), { ok: true, value: 90 })
assert.deepEqual(parseDuration('45m'), { ok: true, value: 45 })
assert.deepEqual(parseDuration('2h'), { ok: true, value: 120 })
assert.deepEqual(parseDuration('soon'), { ok: false, error: 'INVALID_DURATION' })`,
  },
  {
    id: 'vat',
    file: 'vat.mjs',
    ticket: 'Write `addVat(amount, ratePercent)` that returns the amount with VAT added. Example: 1000 with 18 gives 1180.',
    test: `
import { addVat } from './vat.mjs'
assert.deepEqual(addVat(1000, 18), { ok: true, value: 1180 })
assert.deepEqual(addVat(999, 5), { ok: true, value: 1049 })
assert.deepEqual(addVat(-5, 18), { ok: false, error: 'INVALID_AMOUNT' })`,
  },
  {
    id: 'days',
    file: 'days.mjs',
    ticket: 'Write `daysBetween(a, b)` that returns the whole number of days from date a to date b.',
    test: `
import { daysBetween } from './days.mjs'
assert.deepEqual(daysBetween('2026-11-01', '2026-11-29'), { ok: true, value: 28 })
assert.deepEqual(daysBetween('2026-03-01', '2026-02-27'), { ok: true, value: -2 })
assert.deepEqual(daysBetween('yesterday', '2026-11-29'), { ok: false, error: 'INVALID_DATE' })`,
  },
  {
    id: 'split',
    file: 'split.mjs',
    ticket: 'Write `splitBill(total, people)` that splits a bill as evenly as possible between people.',
    test: `
import { splitBill } from './split.mjs'
const r = splitBill(1000, 3)
assert.equal(r.ok, true)
assert.equal(r.value.reduce((a, b) => a + b, 0), 1000)
assert.ok(r.value.every(Number.isInteger))
assert.deepEqual(splitBill(1000, 0), { ok: false, error: 'INVALID_PEOPLE' })`,
  },
  {
    id: 'isodate',
    file: 'isodate.mjs',
    ticket: 'Write `toDateString(input)` that turns a timestamp in milliseconds or a Date into a date string.',
    test: `
import { toDateString } from './isodate.mjs'
assert.deepEqual(toDateString(Date.UTC(2026, 10, 29, 23, 30)), { ok: true, value: '2026-11-29' })
assert.deepEqual(toDateString(new Date(Date.UTC(2026, 0, 5))), { ok: true, value: '2026-01-05' })
assert.deepEqual(toDateString('banana'), { ok: false, error: 'INVALID_DATE' })`,
  },
  {
    id: 'percent',
    file: 'percent.mjs',
    ticket: 'Write `parsePercent(text)` that reads strings like "12.5%" and returns the number.',
    test: `
import { parsePercent } from './percent.mjs'
assert.deepEqual(parsePercent('12.5%'), { ok: true, value: 12.5 })
assert.deepEqual(parsePercent('100%'), { ok: true, value: 100 })
assert.deepEqual(parsePercent('lots'), { ok: false, error: 'INVALID_PERCENT' })`,
  },
]
