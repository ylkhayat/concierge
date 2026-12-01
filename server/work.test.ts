import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brief, component, remember, workFor, type WorkStore } from './work.ts'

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
