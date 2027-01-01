import { pendingOf } from './planSync.ts'
import assert from 'node:assert/strict'
import { withinRules } from './planRules.ts'
import { test } from 'node:test'
import { commentMarked, change, apply, opOf, topDown, type Plan } from './plans.ts'

const blank = (): Plan => ({
  id: 'x',
  title: 't',
  brief: '',
  method: 'agile',
  nodes: [],
  links: [],
  messages: [],
  costUsd: 0,
  at: '',
})

test('op lines are read, other lines are not', () => {
  assert.deepEqual(opOf('@op {"op":"link","from":"a","to":"b"}'), { op: 'link', from: 'a', to: 'b' })
  assert.equal(opOf('Adding the epics now.'), undefined)
  assert.equal(opOf('@op {broken'), undefined)
})

test('the map: adds, parents, links without loops, removal takes children', () => {
  const p = blank()
  apply(p, { op: 'add', id: 'g', kind: 'goal', title: 'Goal' }, 'agent')
  apply(p, { op: 'add', id: 'e1', kind: 'epic', title: 'E1', parent: 'g' }, 'agent')
  apply(p, { op: 'add', id: 't1', kind: 'ticket', title: 'T1', parent: 'e1', priority: 2 }, 'agent')
  apply(p, { op: 'add', id: 't2', kind: 'ticket', title: 'T2', parent: 'nope' }, 'agent')
  assert.equal(p.nodes.find((n) => n.id === 't2')!.parent, undefined) // an unknown parent is dropped
  assert.ok(apply(p, { op: 'link', from: 't1', to: 't2' }, 'agent'))
  assert.ok(!apply(p, { op: 'link', from: 't2', to: 't1' }, 'agent')) // a loop
  apply(p, { op: 'update', id: 'e1', parent: 't1' }, 'you') // under its own child: refused
  assert.equal(p.nodes.find((n) => n.id === 'e1')!.parent, 'g')
  apply(p, { op: 'add', id: 't1', kind: 'ticket', title: 'T1 renamed' }, 'agent') // add again: an update
  assert.equal(p.nodes.filter((n) => n.id === 't1').length, 1)
  assert.equal(p.nodes.find((n) => n.id === 't1')!.title, 'T1 renamed')
  apply(p, { op: 'remove', id: 'e1' }, 'you')
  assert.deepEqual(
    p.nodes.map((n) => n.id),
    ['g', 't2'],
  )
  assert.equal(p.links.length, 0)
})

test('parents come before their children', () => {
  const order = topDown([
    { id: 't', kind: 'ticket', title: '', parent: 'e' },
    { id: 'e', kind: 'epic', title: '', parent: 'g' },
    { id: 'g', kind: 'goal', title: '' },
  ]).map((n) => n.id)
  assert.deepEqual(order, ['g', 'e', 't'])
})

test('an existing project comes in as the map: milestones, epics, tickets, blocks; Linear items stay as Linear has them', async () => {
  const { mergeProject } = await import('./plans.ts')
  const p = blank()
  const issue = (id: string, identifier: string, extra: object = {}) => ({
    id,
    identifier,
    title: identifier,
    url: `u/${identifier}`,
    state: { name: 'Todo', type: 'unstarted' },
    relations: { nodes: [] },
    ...extra,
  })
  const pr = {
    id: 'P',
    name: 'Seats',
    url: 'u/P',
    content: 'Vision',
    lead: { id: 'me', name: 'Me' },
    members: {
      nodes: [
        { id: 'a', name: 'Ana' },
        { id: 'b', name: 'Ben' },
      ],
    },
    teams: { nodes: [{ id: 'T' }] },
    projectMilestones: { nodes: [{ id: 'M1xxxxx', name: 'Beta' }] },
    issues: {
      nodes: [
        issue('E', 'ENG-1'),
        issue('A', 'ENG-2', {
          parent: { id: 'E' },
          relations: { nodes: [{ type: 'blocks', relatedIssue: { id: 'B' } }] },
        }),
        issue('B', 'ENG-3', { projectMilestone: { id: 'M1xxxxx' } }),
      ],
    },
  }
  mergeProject(p, pr, 'me')
  assert.equal(p.project!.lead, true)
  assert.equal(p.team, 'T')
  const get = (id: string) => p.nodes.find((n) => n.id === id)!
  assert.equal(get('ENG-1').kind, 'epic')
  assert.equal(get('ENG-2').parent, 'ENG-1')
  assert.equal(get('ENG-3').parent, 'm:M1xxxx')
  assert.equal(get('ENG-1').parent, 'g')
  assert.deepEqual(p.links, [{ from: 'ENG-2', to: 'ENG-3' }])
  // in Linear: changed here all the same, pending until it is written; and a later read of Linear keeps the change
  assert.ok(apply(p, { op: 'update', id: 'ENG-2', title: 'Renamed here' }, 'you'))
  assert.deepEqual(
    pendingOf(p).map((x) => [x.id, x.what.join()]),
    [['ENG-2', 'title']],
  )
  assert.ok(!apply(p, { op: 'remove', id: 'ENG-2' }, 'agent'))
  mergeProject(p, pr, 'me') // again: nothing doubles
  assert.equal(p.nodes.length, 5)
  assert.equal(p.links.length, 1)
  mergeProject(p, { ...pr, lead: { id: 'someone', name: 'Sam' } }, 'me')
  assert.ok(!apply(p, { op: 'vision', text: 'new' }, 'agent')) // not the lead: no vision
})

test('a question asked again while it waits for you is one question, as it is asked now', () => {
  const p = blank(),
    ask = (options: string[]) => apply(p, { op: 'ask', q: 'Emails while paused?', options, pick: 0 }, 'agent')
  ask(['All', 'Billing only', 'None'])
  apply(p, { op: 'ask', q: 'Can the owner pause?', options: ['Yes', 'No'] }, 'agent')
  ask(['All', 'None'])
  assert.deepEqual(
    p.asks?.map((a) => [a.q, a.options.length]),
    [
      ['Can the owner pause?', 2],
      ['Emails while paused?', 2],
    ],
  )
})
test('the agent asks with options and suggests what is next: kept for the page, malformed ones dropped', () => {
  const p = blank()
  assert.ok(
    apply(p, { op: 'ask', q: 'Emails while paused?', options: ['All', 'Billing only', 'None'], pick: 1 }, 'agent'),
  )
  assert.ok(!apply(p, { op: 'ask', q: 'One option only', options: ['Yes'] }, 'agent'))
  assert.ok(
    apply(p, { op: 'next', items: ['Fit it to 6 weeks', 'Add acceptance criteria', 'a', 'b', 'too many'] }, 'agent'),
  )
  assert.deepEqual(p.asks, [{ q: 'Emails while paused?', options: ['All', 'Billing only', 'None'], pick: 1 }])
  assert.equal(p.suggest!.length, 4)
})

test('the angles not explored yet: the whole list each reply, under a node only when it exists; a ticket carries what it still needs', () => {
  const p = { nodes: [], links: [] } as unknown as Plan
  apply(p, { op: 'add', id: 'g', kind: 'goal', title: 'G' }, 'agent')
  apply(p, { op: 'add', id: 't1', kind: 'ticket', title: 'T', parent: 'g', refine: 'pick the provider' }, 'agent')
  assert.equal(p.nodes[1].refine, 'pick the provider')
  apply(p, { op: 'update', id: 't1', refine: '' }, 'you')
  assert.equal(p.nodes[1].refine, undefined)
  assert.ok(
    apply(
      p,
      {
        op: 'gaps',
        items: [
          { area: 'Compliance', title: 'GDPR assessment', why: 'personal data', under: 'g' },
          { area: 'security', title: 'Roles', why: 'who sees what', under: 'nope' },
          { area: 'x', title: '', why: '' },
        ],
      },
      'agent',
    ),
  )
  assert.deepEqual(p.gaps, [
    { id: 'gap0', area: 'compliance', title: 'GDPR assessment', why: 'personal data', under: 'g' },
    { id: 'gap1', area: 'security', title: 'Roles', why: 'who sees what' },
  ])
  apply(p, { op: 'gaps', items: [] }, 'agent')
  assert.deepEqual(p.gaps, [])
})

test('a change is in the plan at once; it is merged into its items as the plan is sent', async () => {
  const { newPlan, edit, setScenario, mergeChanges, planNow, planOf } = await import('./plans.ts')
  const p = newPlan('S', 'brief')
  edit(p.id, [
    { op: 'add', id: 'g', kind: 'goal', title: 'G' },
    { op: 'add', id: 'e', kind: 'epic', title: 'E', parent: 'g' },
    { op: 'add', id: 'a', kind: 'ticket', title: 'A', parent: 'e', estimate: 3 },
  ])
  setScenario(p.id, [
    { op: 'move', id: 'a', cut: true },
    { op: 'update', id: 'a', title: 'A2' },
    { op: 'next', items: ['x'] } as never,
  ])
  assert.equal(planOf(p.id).scenario?.ops.length, 2) // changes to the map are kept, reply ops are not
  const before = planNow(planOf(p.id)).nodes
  assert.equal(before.find((n) => n.id === 'a')!.title, 'A2')
  mergeChanges(planOf(p.id))
  assert.deepEqual(planOf(p.id).nodes, before) // nothing moves when it is merged
  assert.equal(planOf(p.id).nodes.find((n) => n.id === 'a')!.parent, 'later')
  assert.equal(planOf(p.id).nodes.find((n) => n.id === 'a')!.title, 'A2')
  assert.equal(planOf(p.id).scenario, undefined)
})

test('undo and redo: each edit and scenario change is a step; Linear ends the history', async () => {
  const { newPlan, edit, setScenario, undoRedo, withHistory } = await import('./plans.ts')
  const p = newPlan('h', '')
  edit(p.id, [{ op: 'add', id: 't1', kind: 'ticket', title: 'One' }])
  edit(p.id, [{ op: 'update', id: 't1', title: 'Two' }])
  setScenario(p.id, [{ op: 'move', id: 't1', cut: true }])
  assert.equal(withHistory(p)!.undo, 3)
  undoRedo(p.id, true)
  assert.equal(p.scenario, undefined)
  undoRedo(p.id, true)
  assert.equal(p.nodes[0].title, 'One')
  undoRedo(p.id, false)
  assert.equal(p.nodes[0].title, 'Two')
  assert.deepEqual([withHistory(p)!.undo, withHistory(p)!.redo], [2, 1])
  edit(p.id, [{ op: 'update', id: 't1', title: 'Three' }]) // a new change drops the redo
  assert.equal(withHistory(p)!.redo, 0)
  assert.throws(() => undoRedo(p.id, false), /Nothing to redo/)
})

test('a move resizes: the estimate changes in the plan and is a Linear write for an issue there', async () => {
  const { impact } = await import('../src/planDiff.ts')
  const { applyAll } = await import('./planOps.ts')
  const { sizeFor } = await import('../src/planStream.ts')
  const p = blank()
  apply(p, { op: 'add', id: 't1', kind: 'ticket', title: 'T1', estimate: 3 }, 'agent')
  p.nodes[0].created = { id: 'lin1', identifier: 'ENG-1', url: '' }
  const w = applyAll(p, [{ op: 'move', id: 't1', estimate: 8 }])
  assert.equal(w.nodes[0].estimate, 8)
  assert.equal(p.nodes[0].estimate, 3)
  assert.deepEqual(impact(p, w, 1, 5).writes[0].patch, { estimate: 8 })
  assert.equal(sizeFor(3, 30, 60), 5)
  assert.equal(sizeFor(3, 30, 5), 1)
})

test('evidence is kept short, three at most, and a link only when it is a web one', async () => {
  const { becauseOf } = await import('./planOps.ts')
  assert.equal(becauseOf(undefined), undefined)
  const b = becauseOf([
    { source: 'amplitude', text: 'x', url: 'javascript:alert(1)' },
    { source: 's', text: 't', url: 'https://a.b' },
    { text: 'no source' },
    {},
    { source: 'a', text: 'b' },
    { source: 'c', text: 'd' },
  ])!
  assert.equal(b.length, 3)
  assert.equal(b[0].url, undefined)
  assert.equal(b[1].url, 'https://a.b')
})

test('the planner changes come in with their turn; yours, added meanwhile, win over its later ones', async () => {
  const { newPlan, edit, addToScenario, change, planOf } = await import('./plans.ts')
  const p = newPlan('D', '')
  edit(p.id, [
    { op: 'add', id: 'e', kind: 'epic', title: 'E' },
    { op: 'add', id: 'a', kind: 'ticket', title: 'A', parent: 'e' },
  ])
  change(
    p,
    { op: 'add', id: 'b', kind: 'ticket', title: 'B', parent: 'e', because: [{ source: 'amplitude', text: 'x' }] },
    't1',
  )
  addToScenario(p.id, [{ op: 'move', id: 'a', estimate: 8, turn: 'forged' } as never])
  change(p, { op: 'move', id: 'a', estimate: 1 }, 't1') // you moved it: dropped
  change(p, { op: 'remove', id: 'nope' }, 't1') // does nothing: dropped
  const ops = planOf(p.id).scenario!.ops
  assert.deepEqual(
    ops.map((o) => [o.op, o.turn]),
    [
      ['add', 't1'],
      ['move', undefined],
    ],
  )
  assert.equal(planOf(p.id).nodes.length, 2) // nothing applied yet
})

test('the same change added twice (Fix pressed again) is kept once', async () => {
  const { newPlan, edit, addToScenario, planOf } = await import('./plans.ts')
  const p = newPlan('F', '')
  edit(p.id, [{ op: 'add', id: 'a', kind: 'ticket', title: 'A' }])
  addToScenario(p.id, [{ op: 'move', id: 'a', priority: 2 }])
  addToScenario(p.id, [
    { op: 'move', id: 'a', priority: 2 },
    { op: 'move', id: 'a', priority: 3 },
  ])
  assert.deepEqual(
    planOf(p.id).scenario!.ops.map((o) => (o as { priority: number }).priority),
    [2, 3],
  )
})

test('an update renaming what is in Linear goes into the plan as a Linear change; a refused one is said', () => {
  const p = {
    id: 'p',
    title: 'P',
    brief: '',
    method: 'agile',
    nodes: [{ id: 'AI-1640', kind: 'ticket', title: 'Youssef and Mike agree', created: { id: 'u', url: 'x' } }],
    links: [],
    messages: [],
    costUsd: 0,
    at: '',
  } as unknown as Parameters<typeof change>[0]
  assert.equal(
    change(p, { op: 'update', id: 'AI-1640', title: 'Agree the onboarding skeleton', moscow: 'must' } as never, 't1'),
    undefined,
  )
  const ops = p.scenario!.ops
  assert.deepEqual(
    ops.map((o) => o.op),
    ['linear', 'update'],
  )
  assert.equal((ops[0] as { title?: string }).title, 'Agree the onboarding skeleton')
  assert.match(change(p, { op: 'remove', id: 'AI-1640' } as never, 't1') ?? '', /in Linear/)
})

test("the planner's changes stay within its workspace's rules: an allowed priority, no estimate where sizing is off", () => {
  const r = { status: 'auto' as const, priorities: [2, 3, 4] as (1 | 2 | 3 | 4)[], titleMax: 70, estimates: false }
  assert.equal(
    (
      withinRules(opOf('@op {"op":"add","id":"t1","kind":"ticket","title":"x","priority":1,"estimate":3}')!, r) as {
        priority?: number
        estimate?: number
      }
    ).priority,
    2,
  )
  assert.equal(
    (
      withinRules(opOf('@op {"op":"add","id":"t1","kind":"ticket","title":"x","estimate":3}')!, r) as {
        estimate?: number
      }
    ).estimate,
    undefined,
  )
  const p = withinRules(opOf('@op {"op":"propose","ops":[{"op":"move","id":"t1","priority":1}]}')!, r) as unknown as {
    ops: { priority?: number }[]
  }
  assert.equal(p.ops[0].priority, 2)
  assert.equal(
    (
      withinRules(opOf('@op {"op":"move","id":"t1","priority":1}')!, { ...r, priorities: [1, 2, 3, 4] }) as {
        priority?: number
      }
    ).priority,
    1,
  ) // Urgent allowed: kept
})

test("a rewrite of the PRD's Product part is one of the plan's changes; a decision is kept apart", async () => {
  const { newPlan, change, planOf } = await import('./plans.ts')
  const p = newPlan('P', '')
  assert.equal(change(p, { op: 'prd', product: 'Users can pause a call.' }, 't1'), undefined)
  assert.deepEqual(
    planOf(p.id).scenario!.ops.map((o) => o.op),
    ['prd'],
  )
  const { BOARD } = await import('./planOps.ts')
  assert.equal(BOARD.has('decision'), false)
})

test('a PRD op with its text under another name still carries it', () => {
  assert.equal((opOf('@op {"op":"prd","text":"Agreed: X"}') as { product: string }).product, 'Agreed: X')
})

test('a spinoff makes a plan of its own at once, local only: the items are copied there, tied to this one, its planner is started, and they leave this plan', async () => {
  const { newPlan, edit, spinNow, planNow, planOf, plans } = await import('./plans.ts')
  const p = newPlan('Chief of Staff', 'brief')
  edit(p.id, [
    { op: 'add', id: 'g', kind: 'goal', title: 'G' },
    { op: 'add', id: 'e1', kind: 'epic', title: 'Knows my day', parent: 'g' },
    { op: 'add', id: 'e4', kind: 'epic', title: 'Knows me', parent: 'g' },
    { op: 'add', id: 't1', kind: 'ticket', title: 'Learned memory', parent: 'e4' },
    { op: 'add', id: 't2', kind: 'ticket', title: 'Preferences', parent: 'e4' },
    { op: 'link', from: 't1', to: 't2' },
  ])
  const q = planOf(p.id),
    started: string[] = []
  const start = (id: string) => void started.push(id)
  assert.match(spinNow(q, { op: 'spinoff', title: 'X', ids: ['nope'] }, 'turn', start) ?? '', /none of those ids/)
  assert.equal(spinNow(q, { op: 'spinoff', title: 'Knows me', ids: ['e4'], tie: 'needs' }, 'turn', start), undefined)
  const made = plans().find((x) => x.title === 'Knows me')!
  assert.deepEqual(
    made.nodes.map((n) => [n.id, n.parent]),
    [
      ['e4', undefined],
      ['t1', 'e4'],
      ['t2', 'e4'],
    ],
  )
  assert.deepEqual(made.links, [{ from: 't1', to: 't2' }])
  assert.deepEqual(made.ties, [{ to: p.id, kind: 'needs' }])
  assert.deepEqual(started, [made.id]) // its planner starts by itself
  assert.deepEqual(planOf(p.id).spun, [{ id: made.id, title: 'Knows me', turn: 'turn' }]) // the conversation shows it under that reply
  assert.deepEqual(
    made.messages.map((m) => m.who),
    ['agent'],
  ) // no words put in your mouth
  assert.equal(spinNow(q, { op: 'spinoff', title: 'knows me', ids: ['e4'] }, 'turn2', start), undefined) // said again: made once
  assert.equal(plans().filter((x) => x.title === 'Knows me').length, 1)
  assert.deepEqual(
    planNow(planOf(p.id)).nodes.map((n) => n.id),
    ['g', 'e1'],
  )
})

test('a split takes what was added since the plan was sent, also once it was removed (a young plan is mostly that)', async () => {
  const { newPlan, change, spinNow, leftOut, planOf, plans } = await import('./plans.ts')
  const p = planOf(newPlan('Young', 'brief').id)
  for (const o of [
    { op: 'add', id: 'e4', kind: 'epic', title: 'Knows me' },
    { op: 'add', id: 't1', kind: 'ticket', title: 'Memory', parent: 'e4' },
    { op: 'remove', id: 'e4' },
  ] as const)
    assert.equal(change(p, o, 'a'), undefined)
  assert.deepEqual(
    leftOut(p).map((n) => n.id),
    ['e4'],
  ) // the planner is told: removed, and in no plan
  assert.equal(
    spinNow(p, { op: 'spinoff', title: 'Knows me', ids: ['e4'] }, 'b', () => {}),
    undefined,
  )
  assert.deepEqual(
    plans()
      .find((x) => x.title === 'Knows me' && x.ties?.[0].to === p.id)!
      .nodes.map((n) => n.id),
    ['e4', 't1'],
  )
  assert.deepEqual(leftOut(p), [])
})

test('a plan is for the repository set on it, else the one most of its tickets are in', async () => {
  const { repoOf } = await import('./plans.ts')
  const n = (identifier: string, url = '') =>
    ({ id: identifier, kind: 'ticket', title: 't', created: { id: '1', identifier, url } }) as never
  assert.equal(repoOf({ nodes: [n('AI-1'), n('AI-2'), n('WA-3')] }, { AI: 'o/agent', WA: 'o/web' }, []), 'o/agent')
  assert.equal(repoOf({ nodes: [n('#4', 'https://github.com/me/app/issues/4')] }, {}), 'me/app')
  assert.equal(repoOf({ repo: 'o/set', nodes: [n('AI-1')] }, { AI: 'o/agent' }), 'o/set')
  // none is not an answer while a repository is watched: its organization's first, else the first
  assert.equal(repoOf({ nodes: [], org: 'me' }, {}, ['o/agent', 'me/app']), 'me/app')
  assert.equal(repoOf({ nodes: [] }, {}, ['o/agent', 'me/app']), 'o/agent')
  assert.equal(repoOf({ nodes: [] }, {}, []), undefined)
})

test("a Linear comment the planner drafted says which agent drafted it, once, whichever agent's marker it has", () => {
  assert.equal(commentMarked('Split it.', 'Codex'), '*Generated by Codex*\n\nSplit it.')
  assert.equal(commentMarked('Split it.', 'Claude Code'), '*Generated by Claude Code*\n\nSplit it.')
  assert.equal(commentMarked('_Generated by Codex_\n\nSplit it.', 'Claude Code'), '_Generated by Codex_\n\nSplit it.')
  assert.equal(
    commentMarked('*Generated by Claude Code*\n\nSplit it.', 'Codex'),
    '*Generated by Claude Code*\n\nSplit it.',
  )
})

test('a plan cut twice by a restart on the same words stops and says so; one at rest is left alone', async () => {
  const { resumeCut, planWorking, newPlan } = await import('./plans.ts')
  const p = newPlan('Cut', 'brief')
  resumeCut(p.id) // (not busy: nothing to put right)
  assert.equal(p.error, undefined)
  const at = '2026-12-25T10:00:00.000Z'
  p.messages.push({ who: 'you', text: 'Read the repository.', at })
  Object.assign(p, { busy: true, live: 'half an ans', cutAt: at })
  assert.equal(planWorking(p.id), false)
  resumeCut(p.id)
  assert.equal(p.busy, false)
  assert.equal(p.live, undefined)
  assert.match(p.error ?? '', /cut the planner off twice/)
  assert.equal(p.messages.length, 1) // (nothing is run again, nothing is added)
})

test('with very many changes the older half is merged, and none is lost', async () => {
  const { newPlan, change, planNow, planOf } = await import('./plans.ts')
  const p = planOf(newPlan('Many', '').id)
  for (let i = 0; i < 950; i++) change(p, { op: 'add', id: `t${i}`, kind: 'ticket', title: `T${i}` }, 'turn')
  assert.ok(p.scenario!.ops.length <= 400)
  assert.equal(new Set(planNow(p).nodes.map((n) => n.id)).size, 950)
})

test("the agreement shows Product's part as last rewritten, and taking the reply out brings back what was there", async () => {
  const { newPlan, change, withHistory, setScenario, mergeChanges, planOf } = await import('./plans.ts')
  const p = planOf(newPlan('Agreed', '').id)
  p.prdHeld = { text: '', at: '' }
  change(p, { op: 'prd', product: '## Goal\nPause a seat' } as never, 'turn')
  assert.match(withHistory(p)!.prdHeld!.text, /Pause a seat/)
  assert.equal(p.prdHeld.text, '') // not held apart from the reply yet
  setScenario(p.id, [])
  assert.doesNotMatch(withHistory(p)!.prdHeld?.text ?? '', /Pause a seat/)
  change(p, { op: 'prd', product: '## Goal\nPause a seat' } as never, 'turn')
  mergeChanges(p)
  assert.match(p.prdHeld.text, /Pause a seat/)
  assert.equal(p.scenario, undefined)
})
