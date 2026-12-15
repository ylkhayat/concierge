import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PlanNode } from './planOps.ts'
import { pendingOf, pendingText, rawDesc, snapOf, takeTracker } from './planSync.ts'

const made = (id: string, more: Partial<PlanNode> = {}): PlanNode => {
  const n: PlanNode = {
    id,
    kind: 'ticket',
    title: id,
    parent: 'e',
    created: { id: `lin-${id}`, identifier: id, url: 'u' },
    state: { name: 'Backlog', type: 'backlog' },
    ...more,
  }
  n.synced = snapOf(n)
  return n
}
const epic = () => made('e', { kind: 'epic', parent: 'g' })
const plan = (nodes: PlanNode[], more = {}) => ({ id: 'p', nodes, links: [], ...more })

test('nothing is pending for a plan as its tracker has it; a new item is', () => {
  assert.deepEqual(pendingOf(plan([epic(), made('A-1')])), [])
  const p = plan([epic(), made('A-1'), { id: 't9', kind: 'ticket', title: 'New one', parent: 'e' }])
  assert.deepEqual(pendingOf(p), [{ kind: 'create', id: 't9', title: 'New one', what: ['new'] }])
})

test('what you change on an item in the tracker is pending, field by field', () => {
  const a = made('A-1', { estimate: 2, priority: 3 })
  Object.assign(a, { title: 'Renamed', estimate: 5, priority: 2, assigneeId: 'u2', assignee: 'Dana' })
  const [u] = pendingOf(plan([epic(), a]))
  assert.equal(u.kind, 'update')
  assert.deepEqual(u.what, ['title', 'estimate 2 → 5', 'priority medium → high', 'assigned to Dana'])
  assert.deepEqual(u.kind === 'update' && u.patch, { title: 'Renamed', estimate: 5, priority: 2, assigneeId: 'u2' })
  // moved under another issue, cut to Later, and a state set here
  const e2 = made('e2', { kind: 'epic', parent: 'g' })
  const b = made('B-1')
  b.parent = 'e2'
  const c = made('C-1')
  c.parent = 'later'
  const d = made('D-1')
  d.state = { name: 'Done', type: 'completed' }
  const list = pendingOf(plan([epic(), e2, b, c, d]))
  assert.deepEqual(
    list.map((x) => x.what),
    [['under e2'], ['to Backlog (cut)'], ['to Done']],
  )
  // an item never compared with its tracker says nothing yet
  const legacy = made('L-1')
  delete legacy.synced
  legacy.title = 'Changed long ago'
  assert.deepEqual(pendingOf(plan([legacy])), [])
})

test('on GitHub only what an issue holds is written', () => {
  const a = made('A-1', { created: { id: '7', identifier: '#7', url: 'u', node: 'I_7' }, priority: 3 })
  a.priority = 1
  a.title = 'Renamed'
  assert.deepEqual(pendingOf(plan([a]))[0].what, ['title'])
})

test('dependencies and ties not written yet are pending, each once', () => {
  const p = plan([epic(), made('A-1'), made('A-2')], {
    links: [
      { from: 'A-1', to: 'A-2' },
      { from: 'e', to: 'A-1' },
    ],
    related: ['e>A-1'],
    ties: [
      { to: 'q', kind: 'needs' },
      { to: 'r', kind: 'parallel' },
      { to: 's', kind: 'feeds' },
    ],
    tiesWritten: ['feeds>s'],
  })
  const others = ['q', 'r', 's'].map((id) => ({ id, title: id.toUpperCase(), nodes: [] }))
  const list = pendingOf(p, others)
  assert.deepEqual(
    list.map((x) => [x.kind, x.id]),
    [
      ['link', 'A-1>A-2'],
      ['tie', 'needs>q'],
    ],
  )
  const tie = list[1]
  assert.deepEqual(tie.kind === 'tie' && [tie.first, tie.then], ['q', 'p'])
  assert.equal(pendingText(list), '1 dependency, 1 plan tie')
  assert.equal(
    pendingText([
      ...list,
      { kind: 'create', id: 'x', title: 'x', what: [] },
      { kind: 'create', id: 'y', title: 'y', what: [] },
    ]),
    '2 new, 1 dependency, 1 plan tie',
  )
})

test('reading the tracker keeps what you changed and takes the rest', () => {
  const n = made('A-1', { estimate: 2 })
  n.title = 'Mine' // changed here since
  takeTracker(
    n,
    { ...n.synced!, title: 'Theirs', estimate: 8, state: 'started' },
    { first: 'tracker', stateName: 'In Progress' },
  )
  assert.equal(n.title, 'Mine')
  assert.equal(n.estimate, 8)
  assert.deepEqual(n.state, { name: 'In Progress', type: 'started' })
  assert.deepEqual(pendingOf(plan([n]))[0].what, ['title']) // still pending, and only that
  // never compared: a sync you asked for takes the tracker's; a background read only notes it, so the difference shows
  const a = made('B-1')
  delete a.synced
  takeTracker(a, { ...snapOf(a), title: 'Tracker title' }, { first: 'tracker' })
  assert.equal(a.title, 'Tracker title')
  const b = made('C-1')
  delete b.synced
  b.title = 'Local title'
  takeTracker(b, { ...snapOf(b), title: 'Tracker title' }, { first: 'keep' })
  assert.equal(b.title, 'Local title')
  assert.deepEqual(pendingOf(plan([b]))[0].what, ['title'])
  // only some fields (a light read: state and who has it)
  const c = made('D-1')
  takeTracker(
    c,
    { ...c.synced!, title: 'Other', state: 'completed' },
    { first: 'keep', only: ['state'], stateName: 'Done' },
  )
  assert.equal(c.title, 'D-1')
  assert.equal(c.state?.type, 'completed')
})

test('a description is compared without what Concierge adds when it makes the ticket', () => {
  assert.equal(rawDesc('**Needs refinement:** which cycle\n\nThe body.\n\nEstimate: 3 points'), 'The body.')
  assert.equal(rawDesc('The body.'), 'The body.')
  assert.equal(rawDesc(null), '')
})
