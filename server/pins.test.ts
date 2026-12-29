import assert from 'node:assert/strict'
import { test } from 'node:test'
import { endPins, pin, pins } from './pins.ts'

test('a bookmark ends with its item, and stays while nothing is known of it', () => {
  pin('pr:a', true)
  pin('ticket:B-1', true)
  endPins((key) => key === 'pr:a')
  assert.deepEqual(Object.keys(pins()), ['ticket:B-1'])
  pin('ticket:B-1', false)
  assert.deepEqual(pins(), {})
})
