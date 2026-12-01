import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDate } from '../src/dates.js'

test('parseDate reads ISO dates', () => {
  const r = parseDate('2026-11-29')
  assert.equal(r.ok, true)
  assert.equal(r.value.toISOString(), '2026-11-29T00:00:00.000Z')
  assert.deepEqual(parseDate('2026-02-30'), { ok: false, error: 'INVALID_DATE' })
})
