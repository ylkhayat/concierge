import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brief, component, driverOf, ordered, remember, twoDrivers, workFor, type WorkStore } from './work.ts'

const edges: Record<string, string[]> = {
  'ticket:AI-1': ['pr:o/r#1', 'pr:o/r#2'], 'pr:o/r#1': ['ticket:AI-1'], 'pr:o/r#2': ['ticket:AI-1', 'pr:o/r#3'], 'pr:o/r#3': ['pr:o/r#2'],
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
  assert.deepEqual(w.said.map((x) => x.on), ['pr:o/r#1', 'ticket:AI-9'])
  const text = brief(w, [{ key: 'pr:o/r#1', label: '#1', title: 'one' }, { key: 'ticket:AI-9', label: 'AI-9', title: 'nine' }], 'ticket:AI-9')
  assert.match(text, /on #1 .*No fallback/)
  assert.match(text, /You are on AI-9/)
})

test('a Work brief speaks only of its parts as they are now: memory from a link since undone stays out', () => {
  const w = { id: 'w', at: '', links: [], said: [{ text: 'push #5201', at: '2026-11-19T00:00:00Z', on: 'pr:o/bliro#5201' }, { text: 'keep the log line', at: '2026-11-20T00:00:00Z', on: 'pr:o/desk#2108' }] }
  const b = brief(w, [{ key: 'pr:o/desk#2108', label: '#2108', title: 'x' }, { key: 'ticket:DA-1515', label: 'DA-1515', title: 'y' }], 'pr:o/desk#2108')
  assert.match(b, /keep the log line/)
  assert.doesNotMatch(b, /#5201/)
})

test('a Work that comes apart: the parts no longer linked get a Work of their own, with what was said on them', () => {
  const s: WorkStore = { works: {}, workOf: {} }
  const w = workFor(s, ['pr:o/desk#2108', 'ticket:DA-1515', 'pr:o/bliro#5201'])
  remember(w, 'pr:o/bliro#5201', 'push it')
  remember(w, 'pr:o/desk#2108', 'keep the log line')
  // the link to #5201 is gone: #2108 and DA-1515 are read on their own
  const a = workFor(s, ['pr:o/desk#2108', 'ticket:DA-1515'])
  assert.equal(a.id, w.id)
  assert.deepEqual(Object.keys(s.workOf).filter((k) => s.workOf[k] === a.id).sort(), ['pr:o/desk#2108', 'ticket:DA-1515'])
  assert.deepEqual(a.said.map((x) => x.text), ['keep the log line'])
  const b = workFor(s, ['pr:o/bliro#5201'])
  assert.notEqual(b.id, a.id)
  assert.deepEqual(b.said.map((x) => x.text), ['push it'])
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
  assert.deepEqual(ordered([{ key: 'pr:o/r#9', adr: false, base: 'main', head: 'b' }, { key: 'pr:o/r#10', adr: false, base: 'main', head: 'c' }, { key: 'pr:o/r#3', adr: false, base: 'main', head: 'a' }]), ['pr:o/r#3', 'pr:o/r#9', 'pr:o/r#10'])
  assert.deepEqual(ordered([{ key: 'pr:o/r#2', adr: false, base: 'a', head: 'b', number: 2 }, { key: 'pr:o/r#1', adr: false, base: 'b', head: 'a', number: 1 }]), ['pr:o/r#1', 'pr:o/r#2'])
  assert.deepEqual(ordered([]), [])
})

const T = 'ticket:AB-1', P = 'pr:o/r#12'
test('one driver for a Work: the run that owns what is next', () => {
  const rows: [string, Parameters<typeof driverOf>[0], ReturnType<typeof driverOf>][] = [
    ['no runs', [], undefined],
    ['the ticket only', [{ key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' }], { key: 't1', member: T, session: 's1' }],
    ['the ticket, then a PR run: the work moved to the PR', [{ key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' }, { key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' }], { key: 'p1', member: P, session: 's2' }],
    ['a PR run, then the ticket again: back on the ticket', [{ key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' }, { key: 't2', member: T, state: 'failed', session: 's3', at: '2026-01-01T12:00:00Z' }], { key: 't2', member: T, session: 's3' }],
    ['a stack run drives, even when a PR run is newer', [{ key: 'k1', member: P, state: 'done', session: 's4', at: '2026-01-01T09:00:00Z', stack: true }, { key: 'p1', member: P, state: 'done', session: 's2', at: '2026-01-01T11:00:00Z' }], { key: 'k1', member: P, session: 's4' }],
    ['a live ticket run drives while a PR run is done, newer or a stack run', [{ key: 't1', member: T, state: 'running', at: '2026-01-01T10:00:00Z' }, { key: 'k1', member: P, state: 'done', session: 's4', at: '2026-01-01T11:00:00Z', stack: true }], { key: 't1', member: T }],
    ['two live: the stack run first', [{ key: 'p1', member: P, state: 'running', session: 's2', at: '2026-01-01T11:00:00Z' }, { key: 'k1', member: 'pr:o/r#11', state: 'queued', at: '2026-01-01T10:00:00Z', stack: true }], { key: 'k1', member: 'pr:o/r#11' }],
    ['two live, no stack run: the newest', [{ key: 'p1', member: P, state: 'queued', at: '2026-01-01T11:00:00Z' }, { key: 't1', member: T, state: 'running', session: 's1', at: '2026-01-01T10:00:00Z' }], { key: 'p1', member: P }],
    ['a session wins over a newer run without one', [{ key: 't1', member: T, state: 'done', session: 's1', at: '2026-01-01T10:00:00Z' }, { key: 'p1', member: P, state: 'cancelled', at: '2026-01-01T11:00:00Z' }], { key: 't1', member: T, session: 's1' }],
    ['nothing with a session: the newest', [{ key: 't1', member: T, state: 'done', at: '2026-01-01T10:00:00Z' }, { key: 'p1', member: P, state: 'failed', at: '2026-01-01T11:00:00Z' }], { key: 'p1', member: P }],
  ]
  for (const [name, runs, want] of rows) {
    assert.deepEqual(driverOf(runs), want, name)
    assert.deepEqual(driverOf([...runs].reverse()), want, `${name} (reversed)`)
  }
})

test('two live sessions on one Work are named; one live run, or only ended ones, are not', () => {
  const done = { key: 'p0', member: P, state: 'done' as const, session: 's0', at: '2026-01-01T09:00:00Z' }
  const a = { key: 't1', member: T, state: 'running' as const, at: '2026-01-01T10:00:00Z' }, b = { key: 'p1', member: P, state: 'queued' as const, at: '2026-01-01T11:00:00Z' }
  assert.deepEqual(twoDrivers([done, a, b]), [T, P])
  assert.deepEqual(twoDrivers([done, a]), [])
  assert.deepEqual(twoDrivers([done]), [])
  assert.deepEqual(twoDrivers([b, { ...b, key: 'p2', state: 'running' }]), [P, P]) // two runs on one member are two
})
