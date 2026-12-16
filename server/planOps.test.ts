import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply, applyAll, BOARD, LATER, TBD, type Plan } from './planOps.ts'

const plan = (): Plan => ({
  id: 'p',
  title: 't',
  brief: '',
  method: 'agile',
  messages: [],
  costUsd: 0,
  at: '',
  links: [],
  nodes: [
    { id: 'g', kind: 'goal', title: 'G' },
    { id: 'e1', kind: 'epic', title: 'E1', parent: 'g' },
    { id: 'e2', kind: 'epic', title: 'E2', parent: 'g' },
    { id: 'a', kind: 'ticket', title: 'A', parent: 'e1', priority: 2 },
    {
      id: 'L-1',
      kind: 'ticket',
      title: 'In Linear',
      parent: 'e1',
      priority: 2,
      created: { id: 'x', identifier: 'L-1', url: '' },
    },
  ],
})

test('a move ranks, re-parents, re-prioritises and assigns, Linear items too, on a copy', () => {
  const p = plan()
  const q = applyAll(p, [
    { op: 'move', id: 'L-1', rank: -1, parent: 'e2', priority: 1, assignee: 'Mira', assigneeId: 'u1' },
  ])
  const n = q.nodes.find((x) => x.id === 'L-1')!
  assert.deepEqual([n.rank, n.parent, n.priority, n.assignee, n.assigneeId], [-1, 'e2', 1, 'Mira', 'u1'])
  assert.equal(p.nodes.find((x) => x.id === 'L-1')!.parent, 'e1') // the plan itself is untouched
  // an item in Linear is changed here like any other (the change is written there at the next Write, planSync.ts)
  assert.equal(applyAll(p, [{ op: 'update', id: 'L-1', title: 'x' }]).nodes.find((x) => x.id === 'L-1')!.title, 'x')
})

test('cut puts it under one Later epic at the lowest priority, and back where it was', () => {
  const q = applyAll(plan(), [{ op: 'move', id: 'a', cut: true }])
  const a = q.nodes.find((x) => x.id === 'a')!
  assert.deepEqual([a.parent, a.priority, a.cutFrom], [LATER, 4, 'e1'])
  assert.equal(q.nodes.find((x) => x.id === LATER)!.parent, 'g')
  const r = applyAll(q, [{ op: 'move', id: 'a', cut: false }]).nodes.find((x) => x.id === 'a')!
  assert.deepEqual([r.parent, r.cutFrom], ['e1', undefined])
  // unassign
  assert.equal(
    applyAll(applyAll(plan(), [{ op: 'move', id: 'a', assignee: 'Mira' }]), [
      { op: 'move', id: 'a', assignee: null },
    ]).nodes.find((x) => x.id === 'a')!.assignee,
    undefined,
  )
})

test('linear: an item already in Linear takes new words and a status (in the draft until Apply); a draft item does not', () => {
  const p: Plan = {
    id: 'p',
    title: 'P',
    brief: '',
    method: 'agile',
    nodes: [
      {
        id: 'AI-1640',
        kind: 'ticket',
        title: 'Youssef and Mike agree the skeleton',
        created: { id: 'u1', url: 'x' },
        state: { name: 'Triage', type: 'triage' },
      },
      { id: 't1', kind: 'ticket', title: 'Draft one' },
    ],
    links: [],
    messages: [],
    costUsd: 0,
    at: '',
  }
  assert.ok(BOARD.has('linear'))
  assert.ok(
    apply(p, { op: 'linear', id: 'AI-1640', title: 'Agree the onboarding skeleton', state: 'backlog' }, 'agent'),
  )
  assert.equal(p.nodes[0].title, 'Agree the onboarding skeleton')
  assert.deepEqual(p.nodes[0].state, { name: 'Backlog', type: 'backlog' })
  assert.ok(!apply(p, { op: 'linear', id: 't1', title: 'x' }, 'agent')) // not in Linear: update is for that
  assert.ok(!apply(p, { op: 'linear', id: 'AI-1640', state: 'nonsense' as never }, 'agent')) // nothing it knows to change
})

test('linear-write: a Linear write of its own goes in the draft, and changes nothing on the map', () => {
  const p: Plan = {
    id: 'p',
    title: 'P',
    brief: '',
    method: 'agile',
    nodes: [],
    links: [],
    messages: [],
    costUsd: 0,
    at: '',
  }
  assert.ok(BOARD.has('linear-write'))
  assert.ok(
    apply(
      p,
      {
        op: 'linear-write',
        mutation: 'customViewCreate',
        input: { name: 'Onboarding' },
        why: 'a view of the onboarding epics',
      },
      'agent',
    ),
  )
  assert.equal(p.nodes.length, 0)
  assert.ok(!apply(p, { op: 'linear-write', mutation: 'customViewCreate' } as never, 'agent')) // no input: nothing to make
})

test('to be decided: open decisions are kept as said, and an owner TBD is nobody in Linear', () => {
  const p = plan()
  assert.equal(
    apply(
      p,
      {
        op: 'tbd',
        items: [
          { what: 'Who builds it', under: 'g' },
          { what: 'Who does the DPIA', under: 'nope' },
        ],
      },
      'agent',
    ),
    true,
  )
  assert.deepEqual(p.tbd, [{ what: 'Who builds it', under: 'g' }, { what: 'Who does the DPIA' }])
  apply(p, { op: 'tbd', items: [] }, 'agent')
  assert.equal(p.tbd, undefined)
  const q = applyAll(p, [{ op: 'move', id: 'L-1', assignee: TBD, assigneeId: 'u1' }])
  const n = q.nodes.find((x) => x.id === 'L-1')!
  assert.deepEqual([n.assignee, n.assigneeId], [TBD, undefined])
})
