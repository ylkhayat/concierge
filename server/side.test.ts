import assert from 'node:assert/strict'
import { test } from 'node:test'

test("the latest wins between the stack's word on a PR and what the PR did on its own", async () => {
  const { stackWordHolds } = await import('./side.ts')
  const word = { run: 'r', at: '2026-12-04T10:00:00Z', state: 'marked' as const, sha: 'abc1234', head: 'h1' }
  assert.ok(
    stackWordHolds({ byStack: word, headSha: 'h1', job: { state: 'done', endedAt: '2026-12-04T09:00:00Z' } as never }),
  )
  assert.ok(
    !stackWordHolds({ byStack: word, headSha: 'h1', job: { state: 'done', endedAt: '2026-12-04T11:00:00Z' } as never }),
    'its own run ended since',
  )
  assert.ok(
    !stackWordHolds({ byStack: word, headSha: 'h1', job: { state: 'running' } as never }),
    'its own run is going',
  )
  assert.ok(!stackWordHolds({ byStack: word, headSha: 'h2', job: undefined }), 'pushed or landed since')
})

test('a stack run that ended without its STACK line is unfinished', async () => {
  const { stackEndedEarly } = await import('./side.ts')
  assert.equal(stackEndedEarly({ role: 'stack', state: 'done', summary: 'PR #1: working\nSTACK-x ready' }), true)
  assert.equal(stackEndedEarly({ role: 'stack', state: 'done', summary: 'PR #1: checked abc\n`STACK done`' }), false)
  assert.equal(stackEndedEarly({ role: 'stack', state: 'done', summary: 'STACK needs you: a or b?' }), false)
  assert.equal(stackEndedEarly({ role: 'stack', state: 'running' }), false)
})
