// The quick lane's two pure parts (plans.ts): what a quick question is answered from, and what the planner is told of
// the quick answers it did not see. (The call itself is a model call: never made in a test.)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { quickContext, quickSince, type Plan } from './plans.ts'

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: 'p',
  title: 'Seat pausing',
  brief: 'Let admins pause a seat.',
  method: 'agile',
  nodes: [
    { id: 'g', kind: 'goal', title: 'Pause seats' },
    { id: 'e1', kind: 'epic', title: 'Pause and resume', parent: 'g' },
    {
      id: 't1',
      kind: 'ticket',
      title: 'Admin pauses a member',
      parent: 'e1',
      estimate: 3,
      description: 'From the members table.',
    },
    { id: 't2', kind: 'ticket', title: 'Billing stops', parent: 'g', refine: 'which cycle' },
  ],
  links: [{ from: 't1', to: 't2' }],
  messages: [],
  costUsd: 0,
  at: '2026-01-01T00:00:00Z',
  ...over,
})

test('a quick question is answered from the plan in short, and in full the part it is about', () => {
  const all = quickContext(plan(), undefined, [])
  assert.match(all, /Plan: Seat pausing/)
  assert.match(all, /- t2 \[ticket, under g\] Billing stops \(still needs: which cycle\)/)
  assert.match(all, /Order \(a comes before b\): t1>t2/)
  assert.doesNotMatch(all, /The question is about/)
  const part = quickContext(plan(), 'e1', [])
  assert.match(part, /The question is about "Pause and resume" \(e1\)/)
  assert.match(part, /Admin pauses a member\n {2}From the members table\./)
  // only what sits under it is told in full
  assert.doesNotMatch(part.split('The question is about')[1], /Billing stops/)
})

test('the planner is told of the quick answers given since it last spoke', () => {
  const at = '2026-01-01T00:00:00Z'
  assert.equal(quickSince([{ who: 'you', text: 'hi', at }]), '')
  const told = quickSince([
    { who: 'you', text: 'old q', at, quick: true },
    { who: 'agent', text: 'old a', at, quick: true },
    { who: 'agent', text: 'a planner reply', at },
    { who: 'you', text: 'What is open?', at, quick: true },
    { who: 'agent', text: 'The billing cycle.', at, quick: true },
  ])
  assert.match(told, /Q: What is open\?\nA: The billing cycle\./)
  assert.doesNotMatch(told, /old q/)
})
