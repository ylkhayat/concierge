// A ticket whose plan waits for another plan is held once, with the reason (plans.ts planHold).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planHold, type Plan } from './plans.ts'
import { state } from './store.ts'

const plan = (id: string, ticket: string, type: string, more: Partial<Plan> = {}): Plan => ({
  id,
  title: id.toUpperCase(),
  brief: '',
  method: 'agile',
  nodes: [
    {
      id: ticket,
      kind: 'ticket',
      title: ticket,
      created: { id: `lin-${ticket}`, identifier: ticket, url: 'u' },
      state: { name: type, type },
    },
  ],
  links: [],
  messages: [],
  costUsd: 0,
  at: '2026-01-01T00:00:00Z',
  ...more,
})

test('a ticket of a waiting or replaced plan is held with the reason; others start', () => {
  state.plans = {
    a: plan('a', 'A-1', 'started'),
    b: plan('b', 'B-1', 'backlog', { ties: [{ to: 'a', kind: 'needs' }] }),
    old: plan('old', 'O-1', 'backlog'),
    neu: plan('neu', 'N-1', 'backlog', { ties: [{ to: 'old', kind: 'supersedes' }] }),
  }
  assert.equal(planHold(['A-1']), undefined)
  assert.equal(planHold(['ZZ-9']), undefined) // in no plan
  assert.match(
    planHold(['A-1', 'B-1']) ?? '',
    /B-1 is in the plan “B”, which waits for “A” \(0 of 1 done in Linear\)\. Start it again/,
  )
  assert.match(planHold(['O-1']) ?? '', /was superseded by “NEU”/)
  // what it waited for is done: nothing holds it
  state.plans.a.nodes[0].state = { name: 'Done', type: 'completed' }
  assert.equal(planHold(['B-1']), undefined)
})
