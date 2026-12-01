import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toCents, formatCents } from '../src/money.js'

test('toCents reads whole and decimal amounts', () => {
  assert.deepEqual(toCents('12.34'), { ok: true, value: 1234 })
  assert.deepEqual(toCents('12'), { ok: true, value: 1200 })
  assert.deepEqual(toCents('0.5'), { ok: true, value: 50 })
  assert.deepEqual(toCents('abc'), { ok: false, error: 'INVALID_AMOUNT' })
})

test('formatCents writes two decimals', () => {
  assert.deepEqual(formatCents(1234), { ok: true, value: '12.34' })
  assert.deepEqual(formatCents(5), { ok: true, value: '0.05' })
})
