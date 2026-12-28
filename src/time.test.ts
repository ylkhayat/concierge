import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beatAgo } from './time.ts'

test("a machine's last heartbeat is in seconds while it beats, then in the unit a person reads", () => {
  assert.equal(beatAgo(12), '12s ago')
  assert.equal(beatAgo(180), '3 minutes ago')
  assert.equal(beatAgo(7200), '2 hours ago')
})
