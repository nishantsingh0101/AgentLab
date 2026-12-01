import { test } from 'node:test'
import assert from 'node:assert/strict'
import { invoiceTotal } from '../src/invoice.js'

test('invoiceTotal adds up the lines', () => {
  const lines = [
    { description: 'Design', unitCents: 50000, quantity: 2 },
    { description: 'Hosting', unitCents: 1999, quantity: 1 },
  ]
  assert.deepEqual(invoiceTotal(lines), { ok: true, value: 101999 })
  assert.deepEqual(invoiceTotal('nope'), { ok: false, error: 'INVALID_LINES' })
})
