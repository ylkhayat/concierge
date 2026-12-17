import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Checkpoint } from './board.ts'
import { withStage } from './startLine.ts'

const live = (label: string): Checkpoint =>
  ({ key: 'live', icon: 'working', label, full: 'The agent is at work', at: 't', index: 0, live: true }) as Checkpoint

test('the live row says where the start stands, and only while it has no words of its own', () => {
  assert.equal(withStage([live('Working…')], 'Preparing the workspace')[0].label, 'Preparing the workspace…')
  const q = withStage(
    [live('Working…')],
    'Queued: an agent starts when one is free',
    'All 3 slots busy · 2 runs ahead',
  )[0]
  assert.equal(q.label, 'Queued…')
  assert.match(q.full, /2 runs ahead/)
  assert.equal(withStage([live('Fix the build…')], 'Starting the agent')[0].label, 'Fix the build…') // its own chapter wins
  assert.equal(withStage([live('Working…')])[0].label, 'Working…')
})
