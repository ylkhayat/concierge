import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  asRun,
  brief,
  component,
  driverOf,
  liveOther,
  ordered,
  remember,
  shippedByMerge,
  twoDrivers,
  workFor,
  type WorkStore,
  teamNote,
  teamOf,
} from './work.ts'

const edges: Record<string, string[]> = {
  'ticket:AI-1': ['pr:o/r#1', 'pr:o/r#2'],
  'pr:o/r#1': ['ticket:AI-1'],
  'pr:o/r#2': ['ticket:AI-1', 'pr:o/r#3'],
  'pr:o/r#3': ['pr:o/r#2'],
  'ticket:AI-9': [],
}
const of = (k: string) => edges[k] ?? []

test('a Work is everything linked: a ticket, its PRs, and the stack they are in', () => {
  assert.deepEqual(component('pr:o/r#3', of).sort(), ['pr:o/r#1', 'pr:o/r#2', 'pr:o/r#3', 'ticket:AI-1'])
  assert.deepEqual(component('ticket:AI-9', of), ['ticket:AI-9'])
})

test('one memory: words on one member reach the others, and two Works linked later merge into the older', () => {
  const s: WorkStore = { works: {}, workOf: {} }
  const a = workFor(s, ['pr:o/r#1'], '2026-01-01T00:00:00Z')
  remember(a, 'pr:o/r#1', 'No fallback: deploy the backend first', '2026-01-01T01:00:00Z')
  const b = workFor(s, ['ticket:AI-9'], '2026-01-02T00:00:00Z')
  remember(b, 'ticket:AI-9', 'Keep the old field one release', '2026-01-02T01:00:00Z')
  // linked now: one Work, the older id, both memories in order
  const w = workFor(s, ['pr:o/r#1', 'ticket:AI-9'])
  assert.equal(w.id, a.id)
  assert.equal(Object.keys(s.works).length, 1)
  assert.deepEqual(
    w.said.map((x) => x.on),
    ['pr:o/r#1', 'ticket:AI-9'],
  )
  const text = brief(
    w,
    [
      { key: 'pr:o/r#1', label: '#1', title: 'one' },
      { key: 'ticket:AI-9', label: 'AI-9', title: 'nine' },
    ],
    'ticket:AI-9',
  )
  assert.match(text, /on #1 .*No fallback/)
  assert.match(text, /You are on AI-9/)
})

test('a Work brief speaks only of its parts as they are now: memory from a link since undone stays out', () => {
  const w = {
    id: 'w',
    at: '',
    links: [],
    said: [
      { text: 'push #5201', at: '2026-11-19T00:00:00Z', on: 'pr:o/globex#5201' },
      { text: 'keep the log line', at: '2026-11-20T00:00:00Z', on: 'pr:o/desk#2108' },
    ],
  }
  const b = brief(
    w,
    [
      { key: 'pr:o/desk#2108', label: '#2108', title: 'x' },
      { key: 'ticket:DA-1515', label: 'DA-1515', title: 'y' },
    ],
    'pr:o/desk#2108',
  )
  assert.match(b, /keep the log line/)
  assert.doesNotMatch(b, /#5201/)
})

test('a Work that comes apart: the parts no longer linked get a Work of their own, with what was said on them', () => {
  const s: WorkStore = { works: {}, workOf: {} }
  const w = workFor(s, ['pr:o/desk#2108', 'ticket:DA-1515', 'pr:o/globex#5201'])
  remember(w, 'pr:o/globex#5201', 'push it')
  remember(w, 'pr:o/desk#2108', 'keep the log line')
  w.account = { account: 'work', model: 'opus' }
  // the link to #5201 is gone: #2108 and DA-1515 are read on their own
  const a = workFor(s, ['pr:o/desk#2108', 'ticket:DA-1515'])
  assert.equal(a.id, w.id)
  assert.deepEqual(
    Object.keys(s.workOf)
      .filter((k) => s.workOf[k] === a.id)
      .sort(),
    ['pr:o/desk#2108', 'ticket:DA-1515'],
  )
  assert.deepEqual(
    a.said.map((x) => x.text),
    ['keep the log line'],
  )
  const b = workFor(s, ['pr:o/globex#5201'])
  assert.notEqual(b.id, a.id)
  assert.deepEqual(
    b.said.map((x) => x.text),
    ['push it'],
  )
  // the account picked for it is still each part's, and it is again once they are linked back
  assert.deepEqual([a.account, b.account], [w.account, w.account])
  delete a.account
  assert.deepEqual(workFor(s, ['pr:o/desk#2108', 'pr:o/globex#5201']).account, { account: 'work', model: 'opus' })
})

test('members in order: the ticket, the ADRs, then the builds from the bottom of the stack up, however they are given', () => {
  const members = [
    { key: 'pr:o/r#23', adr: false, base: 'feat/b', head: 'feat/c', number: 23 },
    { key: 'pr:o/r#12', adr: true, base: 'adr/one', head: 'adr/two', number: 12 },
    { key: 'pr:o/r#25', adr: false, base: 'adr/two', head: 'feat/a', number: 25 }, // the bottom build, with the highest number: the stack decides, not the number
    { key: 'ticket:AB-1', adr: false },
    { key: 'pr:o/r#22', adr: false, base: 'feat/a', head: 'feat/b', number: 22 },
    { key: 'pr:o/r#11', adr: true, base: 'main', head: 'adr/one', number: 11 },
  ]
  const want = ['ticket:AB-1', 'pr:o/r#11', 'pr:o/r#12', 'pr:o/r#25', 'pr:o/r#22', 'pr:o/r#23']
  assert.deepEqual(ordered(members), want)
  assert.deepEqual(ordered([...members].reverse()), want)
  assert.deepEqual(members[0].key, 'pr:o/r#23') // pure: the list it was given is as it was
})

test('members in order: PRs on the same base go by number (read from the key when none is given), and a loop of bases ends', () => {
  assert.deepEqual(
    ordered([
      { key: 'pr:o/r#9', adr: false, base: 'main', head: 'b' },
      { key: 'pr:o/r#10', adr: false, base: 'main', head: 'c' },
      { key: 'pr:o/r#3', adr: false, base: 'main', head: 'a' },
    ]),
    ['pr:o/r#3', 'pr:o/r#9', 'pr:o/r#10'],
  )
  assert.deepEqual(
    ordered([
      { key: 'pr:o/r#2', adr: false, base: 'a', head: 'b', number: 2 },
      { key: 'pr:o/r#1', adr: false, base: 'b', head: 'a', number: 1 },
    ]),
    ['pr:o/r#1', 'pr:o/r#2'],
  )
  assert.deepEqual(ordered([]), [])
})

const T = 'ticket:AB-1',
  P = 'pr:o/r#12'
test('one driver for a Work: the run that owns what is next', () => {
  const rows: [string, Parameters<typeof driverOf>[0], ReturnType<typeof driverOf>][] = [
    ['no runs', [], undefined],
    [
      'the ticket only',
      [{ key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' }],
      { key: 't1', member: T, session: 's1' },
    ],
    [
      'the ticket, then a PR run: the work moved to the PR',
      [
        { key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' },
        { key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' },
      ],
      { key: 'p1', member: P, session: 's2' },
    ],
    [
      'a PR run, then the ticket again: back on the ticket',
      [
        { key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' },
        { key: 't2', member: T, state: 'failed', session: 's3', at: '2026-01-01T12:00:00Z' },
      ],
      { key: 't2', member: T, session: 's3' },
    ],
    [
      'a stack run drives, even when a PR run is newer',
      [
        { key: 'k1', member: P, state: 'done', session: 's4', at: '2026-01-01T09:00:00Z', stack: true },
        { key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' },
      ],
      { key: 'k1', member: P, session: 's4' },
    ],
    [
      'a live ticket run drives while a PR run is done, newer or a stack run',
      [
        { key: 't1', member: T, state: 'running', at: '2026-01-01T10:00:00Z' },
        { key: 'k1', member: P, state: 'done', session: 's4', at: '2026-01-01T11:00:00Z', stack: true },
      ],
      { key: 't1', member: T },
    ],
    [
      'two live: the stack run first',
      [
        { key: 'p1', member: P, state: 'running', session: 's2', at: '2026-01-01T11:00:00Z' },
        { key: 'k1', member: 'pr:o/r#11', state: 'queued', at: '2026-01-01T10:00:00Z', stack: true },
      ],
      { key: 'k1', member: 'pr:o/r#11' },
    ],
    [
      'two live, no stack run: the newest',
      [
        { key: 'p1', member: P, state: 'queued', at: '2026-01-01T11:00:00Z' },
        { key: 't1', member: T, state: 'running', session: 's1', at: '2026-01-01T10:00:00Z' },
      ],
      { key: 'p1', member: P },
    ],
    [
      'a session wins over a newer run without one',
      [
        { key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' },
        { key: 'p1', member: P, state: 'cancelled', at: '2026-01-01T11:00:00Z' },
      ],
      { key: 't1', member: T, session: 's1' },
    ],
    [
      'nothing with a session: the newest',
      [
        { key: 't1', member: T, state: 'done', at: '2026-01-01T10:00:00Z' },
        { key: 'p1', member: P, state: 'failed', at: '2026-01-01T11:00:00Z' },
      ],
      { key: 'p1', member: P },
    ],
  ]
  for (const [name, runs, want] of rows) {
    assert.deepEqual(driverOf(runs), want, name)
    assert.deepEqual(driverOf([...runs].reverse()), want, `${name} (reversed)`)
  }
})

test('two live sessions on one Work are named; one live run, or only ended ones, are not', () => {
  const done = { key: 'p0', member: P, state: 'done' as const, session: 's0', at: '2026-01-01T09:00:00Z' }
  const a = { key: 't1', member: T, state: 'running' as const, at: '2026-01-01T10:00:00Z' },
    b = { key: 'p1', member: P, state: 'queued' as const, at: '2026-01-01T11:00:00Z' }
  assert.deepEqual(twoDrivers([done, a, b]), [T, P])
  assert.deepEqual(twoDrivers([done, a]), [])
  assert.deepEqual(twoDrivers([done]), [])
  assert.deepEqual(twoDrivers([b, { ...b, key: 'p2', state: 'running' }]), [P, P]) // two runs on one member are two
})

test('a run or a job read as a Work run: its start (else when it was queued), its session, and an interrupted one as stopped', () => {
  assert.deepEqual(
    asRun('exec:a', T, {
      state: 'interrupted',
      sessionId: 's1',
      queuedAt: '2026-01-01T10:00:00Z',
      startedAt: '2026-01-01T10:05:00Z',
    }),
    { key: 'exec:a', member: T, at: '2026-01-01T10:05:00Z', session: 's1', state: 'cancelled' },
  )
  assert.deepEqual(asRun('o/r#12', P, { state: 'queued', queuedAt: '2026-01-01T11:00:00Z' }), {
    key: 'o/r#12',
    member: P,
    at: '2026-01-01T11:00:00Z',
    state: 'queued',
  })
  assert.deepEqual(asRun('exec:k', P, { state: 'done', sessionId: 's4', queuedAt: '2026-01-01T09:00:00Z' }, true), {
    key: 'exec:k',
    member: P,
    at: '2026-01-01T09:00:00Z',
    session: 's4',
    stack: true,
    state: 'done',
  })
})

test('the live run of a Work that is not this one takes the words; itself, or nothing live, takes none', () => {
  const t = { key: 'exec:t1', member: T, state: 'done' as const, session: 's1', at: '2026-01-01T10:00:00Z' }
  const p = { key: 'o/r#12', member: P, state: 'running' as const, session: 's2', at: '2026-01-01T11:00:00Z' }
  assert.deepEqual(liveOther([t, p], 'exec:t1'), { key: 'o/r#12', member: P, session: 's2' }) // the PR's agent works: the ticket's session is not resumed beside it
  assert.equal(liveOther([t, p], 'o/r#12'), undefined)
  assert.equal(liveOther([t, { ...p, state: 'done' }], 'exec:t1'), undefined) // the newer PR run drives, but nothing is live: no telling
  assert.deepEqual(
    liveOther(
      [
        { ...t, state: 'queued' },
        { ...p, state: 'failed' },
      ],
      'o/r#12',
    ),
    { key: 'exec:t1', member: T, session: 's1' },
  ) // and the other way round
})

test('status follows the Work: every PR merged ships the ticket, unless a run works it or took it up after the merge', () => {
  const m = (at?: string) => ({ state: 'merged' as const, at }),
    run = (state: string, queuedAt: string) => ({ state, queuedAt })
  assert.equal(shippedByMerge([]), false) // no PR at all: nothing shipped
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z')]), true) // no run of its own
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z'), { state: 'open' }]), false) // one of its stack still open
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z'), { state: 'closed' }]), true) // an attempt given up doesn't hold it
  assert.equal(shippedByMerge([{ state: 'closed' }]), false)
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z')], run('done', '2026-01-01T00:00:00Z')), true) // the run that built it, its steps written before the merge
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z')], run('failed', '2026-01-03T00:00:00Z')), false) // taken up again since: new work
  assert.equal(shippedByMerge([m('2026-01-02T00:00:00Z')], run('running', '2026-01-01T00:00:00Z')), false)
  assert.equal(
    shippedByMerge([m('2026-01-01T00:00:00Z'), m('2026-01-04T00:00:00Z')], run('done', '2026-01-03T00:00:00Z')),
    true,
  ) // the last merge counts
  assert.equal(shippedByMerge([m()], run('done', '2026-01-03T00:00:00Z')), true) // merge time unknown
})

test('who is at work on a Work: the live runs, the oldest first, and what one is told when another joins', () => {
  const run = (key: string, state: 'running' | 'queued' | 'done', at: string) => ({
    key,
    member: `pr:${key}`,
    state,
    at,
  })
  const runs = [run('b', 'running', '2'), run('c', 'done', '3'), run('a', 'queued', '1')]
  assert.deepEqual(
    teamOf(runs).map((r) => r.key),
    ['a', 'b'],
  )
  assert.deepEqual(teamOf([run('c', 'done', '3')]), [])
  const note = teamNote('#12', [{ label: '#13', title: 'Seat table' }, { label: 'AC-200' }])
  assert.match(note, /another agent just started on #13 "Seat table"/)
  assert.match(note, /yours \(#12\)/)
  assert.match(note, /Also at work on it: AC-200\./)
  assert.match(note, /never push to its branch/)
  assert.equal(teamNote('#12', []), '')
})
