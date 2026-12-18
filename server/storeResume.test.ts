import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { tooOldToResume } from './store.ts'

const now = Date.parse('2026-12-18T14:00:00Z')
const h = (n: number) => new Date(now - n * 3600_000).toISOString()

test('a run that was going for hours is not revived by a restart; a recent one is', () => {
  assert.equal(tooOldToResume({ queuedAt: h(5), startedAt: h(4) }, now), true)
  assert.equal(tooOldToResume({ queuedAt: h(5), startedAt: h(1) }, now), false)
  assert.equal(tooOldToResume({ queuedAt: h(2) }, now), false) // the start is its queued time when it has none
  assert.equal(tooOldToResume({ queuedAt: h(9) }, now), true)
})

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref())
