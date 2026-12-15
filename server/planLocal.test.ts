// Everything is planned in the plan first: Apply changes the plan alone, and what its tracker does not have yet is
// pending until Write (plans.ts applyScenario, planSync.ts). No tracker is reachable in a test: a write would fail.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyScenario, withHistory, type Plan } from './plans.ts'
import { snapOf } from './planSync.ts'
import { state } from './store.ts'

test('Apply makes the moves in the plan and writes nothing; the changes are pending for Write', async () => {
  const made = {
    id: 'A-1',
    kind: 'ticket' as const,
    title: 'Pause a seat',
    parent: 'g',
    priority: 3 as const,
    created: { id: 'lin-a1', identifier: 'A-1', url: 'u' },
    state: { name: 'Backlog', type: 'backlog' },
  }
  const p: Plan = {
    id: 'p',
    title: 'P',
    brief: '',
    method: 'agile',
    nodes: [
      { id: 'g', kind: 'goal', title: 'Goal', created: { id: 'proj', url: 'u' } },
      { ...made, synced: snapOf(made) },
    ],
    links: [],
    messages: [],
    costUsd: 0,
    at: '2026-01-01T00:00:00Z',
    scenario: {
      ops: [
        { op: 'move', id: 'A-1', priority: 1 },
        { op: 'update', id: 'A-1', estimate: 5 },
        { op: 'add', id: 't2', kind: 'ticket', title: 'Resume a seat', parent: 'g' },
        { op: 'linear-write', mutation: 'issueLabelCreate', input: { name: 'pausing' }, why: 'a label for it' },
      ],
      at: '2026-01-01T00:00:00Z',
    },
  }
  state.plans = { p }
  const r = await applyScenario('p')
  assert.deepEqual(r.results, []) // nothing was sent anywhere, so nothing was refused
  assert.equal(p.nodes.find((n) => n.id === 'A-1')?.priority, 1)
  assert.equal(p.scenario, undefined)
  assert.equal(p.toWrite?.length, 1) // the planner's own Linear write waits for Write too
  const pending = withHistory(p).pending
  assert.deepEqual(
    pending.map((x) => [x.kind, x.id, x.what.join()]),
    [
      ['create', 't2', 'new'],
      ['update', 'A-1', 'estimate ? → 5,priority medium → urgent'],
    ],
  )
})
