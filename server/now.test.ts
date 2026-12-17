import test from 'node:test'
import assert from 'node:assert/strict'
import { nowOf, type NowInput } from './now.ts'
import { prKey, type Go, type PrFact } from './contract.ts'

const pr = (over: Partial<PrFact> = {}): PrFact => ({
  key: prKey('o/r', 12),
  repo: 'o/r',
  number: 12,
  title: 'AB-1 change',
  mine: true,
  state: 'open',
  draft: false,
  head: 'aaa',
  base: 'main',
  baseIsDefault: true,
  behind: false,
  mergeable: 'MERGEABLE',
  ci: 'green',
  review: 'approved',
  waiting: 0,
  fixes: 0,
  drafts: 0,
  stacked: false,
  unlinked: false,
  checkedOut: true,
  adr: false,
  busy: false,
  ...over,
})
const inp = (over: Partial<NowInput> = {}, p: Partial<PrFact> = {}): NowInput => ({
  facts: { prs: [pr(p)], tickets: [] },
  pr: prKey('o/r', 12),
  offered: 0,
  ...over,
})
const go = (act: Go['steps'][number]['act'], state: Go['steps'][number]['state'], text = 'the eval'): Go => ({
  id: 'g1',
  dir: 'Evaluate',
  at: '2026-12-09T12:00:00Z',
  steps: [{ i: 0, act, text, state }],
  results: [],
})

// every line of the precedence, each with everything below it also true where it can be, so the order itself is tested
const below: Partial<NowInput> = { asks: 'keep the flag?', offered: 2 }
const table: [string, NowInput, Partial<ReturnType<typeof nowOf>>][] = [
  [
    '1 the agent runs',
    inp({
      ...below,
      run: { state: 'running', phase: 'Reading the diff', plan: { done: 2, of: 7 }, since: 't0' },
      op: { label: 'Smart rebase', state: 'running' },
      go: go('job', 'running'),
    }),
    {
      who: 'agent',
      state: 'working',
      line: 'The agent is working',
      detail: 'Reading the diff · step 3 of 7',
      stop: true,
      tone: 'run',
      since: 't0',
    },
  ],
  [
    '2 queued',
    inp({ ...below, run: { state: 'queued' }, op: { label: 'Smart rebase', state: 'running' } }),
    { who: 'agent', state: 'queued', line: 'Queued: an agent starts when one is free', stop: true },
  ],
  [
    '3 an op runs',
    inp({
      ...below,
      run: { state: 'done' },
      op: { label: 'Smart rebase', state: 'running' },
      go: go('job', 'running'),
    }),
    { who: 'concierge', state: 'running', line: 'Concierge runs: Smart rebase', stop: false },
  ],
  [
    '4 a job of a go runs',
    inp({ ...below, run: { state: 'failed' }, go: go('job', 'running'), replan: { state: 'running', why: 'x' } }),
    {
      who: 'concierge',
      state: 'running',
      line: 'Concierge runs the job: the eval',
      detail: 'the agent is woken when it ends',
      stop: false,
      tone: 'run',
    },
  ],
  [
    '4 a watch of a go',
    inp({ go: go('watch', 'started', 'CI on #12') }),
    { who: 'concierge', line: 'Concierge watches: CI on #12' },
  ],
  [
    '4 a side quest of a go',
    inp({ go: go('side', 'running', 'fix the lockfile') }),
    { who: 'concierge', line: 'A side quest runs: fix the lockfile' },
  ],
  [
    '5 re-planning',
    inp({
      ...below,
      run: { state: 'failed' },
      replan: { state: 'due', why: 'new comments on #12' },
      go: go('job', 'done'),
    }),
    { who: 'concierge', state: 'replanning', line: 'Re-planning: new comments on #12' },
  ],
  [
    '6 the run failed',
    inp({ ...below, run: { state: 'failed', error: 'out of quota' } }, { state: 'merged' }),
    { who: 'nobody', state: 'failed', line: "The agent's run failed: out of quota", tone: 'fail' },
  ],
  [
    '6 the run was cut',
    inp({ ...below, run: { state: 'interrupted' } }),
    { state: 'failed', line: "The agent's run was interrupted", tone: 'fail' },
  ],
  [
    '6 an op failed',
    inp({
      ...below,
      run: { state: 'done' },
      op: { label: 'Smart rebase', state: 'failed', error: 'conflict in a.ts' },
    }),
    { state: 'failed', line: 'Smart rebase failed: conflict in a.ts' },
  ],
  [
    '7 merged',
    inp({ ...below, run: { state: 'cancelled' } }, { state: 'merged' }),
    { who: 'nobody', state: 'done', line: 'Merged', tone: 'ok' },
  ],
  ['7 closed', inp(below, { state: 'closed' }), { state: 'done', line: 'Closed' }],
  [
    '8 it asks you',
    inp({ ...below, replan: { state: 'capped', why: "the day's spend is used" } }),
    { who: 'you', state: 'asks', line: 'Waits on you: keep the flag?', tone: 'wait' },
  ],
  [
    '9 ready, several ways',
    inp({ offered: 3 }, { review: 'none' }),
    { who: 'you', state: 'ready', line: 'Ready for you: 3 ways forward' },
  ],
  ['9 ready, one way', inp({ offered: 1 }), { line: 'Ready for you: 1 way forward' }],
  ['10 reviewers', inp({}, { review: 'none' }), { who: 'reviewers', state: 'waiting', line: 'Waits on reviewers' }],
  ['10 reviewers, after changes were answered', inp({}, { review: 'changes' }), { who: 'reviewers' }],
  [
    '11 comments wait, nothing offered',
    inp({}, { review: 'changes', waiting: 2 }),
    { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'ok' },
  ],
  ['11 approved', inp({ run: { state: 'none' } }), { who: 'nobody', state: 'done' }],
  ['11 not yours', inp({}, { review: 'none', mine: false }), { who: 'nobody' }],
]
for (const [name, input, want] of table)
  test(`now: ${name}`, () => {
    const got = nowOf(input) as Record<string, unknown>
    for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, k)
  })

test('a watch Concierge runs after the agent ended is Concierge running, never "The agent is working" with Stop', () => {
  const n = nowOf(inp({ run: { state: 'done' }, go: go('watch', 'running', 'until CI is green on #12') }))
  assert.deepEqual([n.who, n.state, n.stop], ['concierge', 'running', false])
  assert.doesNotMatch(n.line, /agent is working/)
  // the agent's own step of a go, sent and not Concierge's, doesn't count; neither does a step that ended
  assert.equal(nowOf(inp({ go: go('agent', 'running') })).who, 'nobody')
  assert.equal(nowOf(inp({ go: go('watch', 'done') })).who, 'nobody')
  const two = go('job', 'running')
  two.steps.push({ i: 1, act: 'watch', text: 'CI', state: 'started' })
  assert.equal(nowOf(inp({ go: two })).detail, 'the agent is woken when it ends, and 1 more')
})

test('a running op is never "all clear": nothing waits and nothing is offered, and it still says Concierge runs', () => {
  const n = nowOf(inp({ run: { state: 'none' }, op: { label: 'Publish', state: 'running' } }))
  assert.deepEqual([n.who, n.state, n.tone], ['concierge', 'running', 'run'])
  assert.notEqual(n.state, 'done')
  assert.doesNotMatch(n.line, /Nothing waits|All clear/i)
})

test("a ticket's view has no PR of its own: merged once every PR of the Work is", () => {
  const prs = [pr({ state: 'merged' }), pr({ number: 13, key: prKey('o/r', 13) })]
  assert.equal(nowOf({ facts: { prs, tickets: [] }, offered: 0 }).line, 'Nothing waits on you here')
  assert.equal(
    nowOf({ facts: { prs: prs.map((p) => ({ ...p, state: 'merged' as const })), tickets: [] }, offered: 0 }).line,
    'Merged',
  )
  assert.equal(nowOf({ facts: { prs: [], tickets: [] }, offered: 0 }).line, 'Nothing waits on you here')
})

test('what the agent left running is not your move: no "Ready for you" while it waits to be woken', () => {
  const n = nowOf({ run: { state: 'done' }, facts: { prs: [], tickets: [] }, offered: 2, waits: { what: 'a watch' } })
  assert.equal(n.who, 'concierge')
  assert.equal(n.state, 'running')
  assert.equal(n.stop, false)
})

test('a run that has started says where its start stands, before its first word, and a queued one says why it waits', () => {
  const at = '2026-12-09T12:00:00Z'
  for (const [start, line] of [
    ['preparing', 'Preparing the workspace'],
    ['starting', 'Starting the agent'],
    ['reading', 'The agent is reading the task'],
  ] as const) {
    const n = nowOf(inp({ run: { state: 'running', since: at, start, phase: 'x' } }))
    assert.equal(n.line, line)
    assert.equal(n.state, 'working')
    assert.equal(n.since, at)
    assert.equal(n.stop, true)
  }
  assert.equal(nowOf(inp({ run: { state: 'running', since: at } })).line, 'The agent is working')
  const q = nowOf(inp({ run: { state: 'queued', since: at, why: 'All 3 slots busy · 2 runs ahead' } }))
  assert.equal(q.state, 'queued')
  assert.equal(q.detail, 'All 3 slots busy · 2 runs ahead')
})
