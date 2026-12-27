import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unawaited } from './unawaited.ts'

test('work left to itself says its failure under its name, with the error whole', async () => {
  const said: unknown[][] = []
  const error = console.error
  console.error = (...a: unknown[]) => void said.push(a)
  const lost = new Error('disk full')
  try {
    unawaited('watches', Promise.reject(lost))
    unawaited('hooks', Promise.resolve())
    await new Promise((r) => setImmediate(r))
  } finally {
    console.error = error
  }
  assert.deepEqual(said, [['watches: failed in the background', lost]])
})
