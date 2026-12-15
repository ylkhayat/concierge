import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickState, rankOf, stageOf } from './linearSync.ts'

const states = [
  { id: 't', name: 'Todo', type: 'unstarted', position: 1 },
  { id: 'p', name: 'In Progress', type: 'started', position: 2 },
  { id: 'r', name: 'In Review', type: 'started', position: 3 },
  { id: 'd', name: 'Done', type: 'completed', position: 4 },
  { id: 'x', name: 'Shipped', type: 'completed', position: 5 },
]
test("a stage picks the team's own status, and none when the team has no such status", () => {
  assert.deepEqual(
    [pickState(states, 'progress')?.id, pickState(states, 'review')?.id, pickState(states, 'done')?.id],
    ['p', 'r', 'd'],
  )
  assert.equal(
    pickState(
      states.filter((s) => s.id !== 'r'),
      'review',
    ),
    undefined,
  )
  assert.deepEqual(states.map(rankOf), [0, 1, 2, 3, 3])
})
test('only a ticket Concierge ran moves: started, then in review with an open pull request, then done when all are merged', () => {
  const t = { id: 'A-1', prs: [] as { repo: string; number: number; url: string }[] }
  const run = [{ ids: ['A-1'], state: 'running' }]
  assert.equal(
    stageOf(t, [], () => undefined),
    undefined,
  )
  assert.equal(
    stageOf(t, [{ ids: ['A-1'], state: 'queued' }], () => undefined),
    undefined,
  )
  assert.equal(
    stageOf(t, run, () => undefined),
    'progress',
  )
  const one = {
    ...t,
    prs: [
      { repo: 'a/b', number: 1, url: '' },
      { repo: 'a/b', number: 2, url: '' },
    ],
  }
  assert.equal(
    stageOf(one, run, (_r, n) => (n === 1 ? { merged: true } : { draft: true })),
    'progress',
  )
  assert.equal(
    stageOf(one, run, (_r, n) => (n === 1 ? { merged: true } : {})),
    'review',
  )
  assert.equal(
    stageOf(one, run, (_r, n) => (n === 1 ? { merged: true } : undefined)),
    'progress',
  ) // one not known here: not done
  assert.equal(
    stageOf(one, run, () => ({ merged: true })),
    'done',
  )
  assert.equal(
    stageOf({ ...t, source: 'github' as const }, run, () => undefined),
    undefined,
  )
  assert.equal(
    stageOf({ ...t, handedTo: 'kim' }, run, () => undefined),
    undefined,
  )
})
