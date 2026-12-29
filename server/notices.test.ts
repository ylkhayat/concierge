// What reaches you outside the page, kind by kind: what waits on you, what you started and failed, and nothing else.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entriesOf, type Entry } from '../shared/inbox.ts'
import type { SetupItem } from '../shared/setup.ts'
import type { Standing } from '../shared/workState.ts'
import { groupOfState } from '../shared/workState.ts'
import { noticesKept, noticesOf, yours, type Told } from './notices.ts'
import { backIn } from './snooze.ts'

const ID = 'acme/app#12'
const entry = (state: Standing, more: Partial<Entry> = {}): Entry => ({ key: `pr:${ID}`, kind: 'pr', id: ID, ref: '#12', repo: 'acme/app', title: 'Export the invoices', state, why: '', group: groupOfState(state.state)!, rank: 'other', at: '2026-01-10T12:00:00Z', detail: '', ...more }) // prettier-ignore
const run = (more = {}) => ({ id: `job:${ID}:1`, at: '2026-01-10T12:00:00Z', task: 'Revise', title: 'Export the invoices', work: `pr:${ID}`, repo: 'acme/app', ...more }) as Told['runs'][number] // prettier-ignore
const failed = { ended: 'failed', endedAt: '2026-01-10T12:05:00Z', error: 'it broke' } as const
const told = (entries: Entry[] = [], runs: Told['runs'] = [], setup: SetupItem[] = []): Told => ({ entries, runs, setup }) // prettier-ignore
const says = (was: Told, now: Told) => noticesOf(was, now).map((n) => `${n.why}: ${n.title}`)
const working = entry({ state: 'working' })
const becomes = (s: Standing, more = {}) => says(told([working]), told([entry(s, more)]))

test('a question, a review asked of you, threads, red CI, a silent run, an interrupted one: something waits on you', () => {
  assert.deepEqual(becomes({ state: 'asks' }), ['waits: #12: Asks you'])
  assert.deepEqual(says(told(), told([entry({ state: 'toreview' })])), ['waits: #12: To review'])
  assert.deepEqual(becomes({ state: 'threads', note: '2' }), ['waits: #12: Threads to answer'])
  assert.deepEqual(becomes({ state: 'ci' }), ['waits: #12: CI failing'])
  assert.deepEqual(becomes({ state: 'silent' }), ['waits: #12: Not responding'])
  assert.deepEqual(becomes({ state: 'cut' }), ['waits: #12: Interrupted'])
})
test('more threads are news, fewer are not, and neither is what already waited', () => {
  const at = (n: number) => told([entry({ state: 'threads', note: String(n) })])
  assert.deepEqual(says(at(1), at(3)), ['waits: #12: New threads'])
  assert.deepEqual(says(at(3), at(1)), [])
  assert.deepEqual(says(at(3), at(3)), [])
  const red = (note?: string) => told([entry({ state: 'ci', ...(note && { note }) })])
  assert.deepEqual(says(red(), red('1 thread to answer')), ['waits: #12: New threads'])
})
test('good news is none: a run that finished, an approval, a merge, green CI, a comment that asks nothing; nor is a conflict', () => {
  for (const state of ['publish', 'reviewed', 'approved', 'reviewers', 'clear', 'rebase', 'stopped'] as const)
    assert.deepEqual(becomes({ state }), [], state)
  assert.deepEqual(says(told([entry({ state: 'approved' })]), told()), []) // merged: out of the list
  const done = run({ ended: 'done', endedAt: failed.endedAt })
  assert.deepEqual(says(told([working], [run()]), told([entry({ state: 'publish' })], [done])), [])
})
test('a run you started that failed is told as failed, once, although it also waits on you', () => {
  const now = told([entry({ state: 'failed' })], [run(failed)])
  assert.deepEqual(says(told([working], [run()]), now), ['failed: #12: Revise failed'])
  assert.deepEqual(says(now, now), [])
  // (the list says it a moment before the record does)
  assert.deepEqual(says(told([working], [run()]), told([entry({ state: 'failed' })], [run()])), [])
  assert.equal(noticesOf(told(), now)[0].body, 'Export the invoices\nit broke')
})
test('one Concierge started by itself waits on you, and a side quest is its agent’s to hear of', () => {
  const by = { asked: { by: 'concierge' } }
  assert.deepEqual(says(told([working], [run(by)]), told([entry({ state: 'failed' })], [run({ ...by, ...failed })])), ['waits: #12: Failed']) // prettier-ignore
  assert.equal(yours(run({ id: 'exec:SIDE-1:2', task: 'Side quest' })), false)
  assert.equal(yours(run({ id: 'run:1' })), false)
})
test('a failed run for no work in particular, and one of work you set aside, are told as failed', () => {
  const loose = run({ id: 'run:1', work: undefined, task: 'Plan', title: 'Split the export', asked: { by: 'you' } })
  assert.deepEqual(noticesOf(told([], [loose]), told([], [{ ...loose, ...failed }]))[0].key, 'run:run:1')
  const away = { away: { how: 'aside' } } as const
  assert.deepEqual(says(told([entry({ state: 'working' }, away)], [run()]), told([entry({ state: 'failed' }, away)], [run(failed)])), ['failed: #12: Revise failed']) // prettier-ignore
  assert.deepEqual(says(told([]), told([entry({ state: 'asks' }, away)])), []) // (what is put away asks for nothing)
})
test('a Publish that did not go through is told as failed', () => {
  assert.deepEqual(becomes({ state: 'publish', note: 'the last try failed' }), ['failed: #12: Publish failed'])
  assert.deepEqual(becomes({ state: 'publish', note: '2 fixes' }), [])
})
test('Setup: a machine that asks, a broken sign-in, wait on you; once', () => {
  const item = { key: 'join:1', at: '', title: 'harbor asks to join', state: 'joining', text: 'Compare the code', act: 'Approve', page: 'machines' } as SetupItem // prettier-ignore
  assert.deepEqual(says(told(), told([], [], [item])), ['waits: harbor asks to join'])
  assert.deepEqual(says(told([], [], [item]), told([], [], [item])), [])
})
test('a stack is told of once', () => {
  const of = (n: number, state: Standing) => entry(state, { key: `pr:acme/app#${n}`, ref: `#${n}`, stack: { key: 'acme/app#1', of: 2 } }) // prettier-ignore
  assert.equal(says(told(), told([of(1, { state: 'ci' }), of(2, { state: 'ci' })])).length, 1)
})
test('the first look only sees what is there; the last ones are kept for a page that was away for a moment', () => {
  const k = noticesKept(),
    asks = told([entry({ state: 'asks' })])
  assert.equal(k.look(asks), false)
  assert.equal(k.look(told([working])), false)
  assert.equal(k.look(asks), true)
  assert.equal(k.look(asks), false)
  assert.equal(k.list().length, 1)
})
test('what is wrong with Concierge itself is not told again each time a laptop wakes and sleeps', () => {
  const k = noticesKept(),
    off = told([], [], [{ key: 'placement', at: '', title: 'No machine', state: 'halted', text: '', act: 'Open', page: 'machines' }]) // prettier-ignore
  k.look(told())
  assert.equal(k.look(off, '2026-01-10T12:00:00Z'), true)
  k.look(told())
  assert.equal(k.look(off, '2026-01-10T13:00:00Z'), false)
  k.look(told())
  assert.equal(k.look(off, '2026-01-11T12:00:00Z'), true)
})
test('set aside, it comes back when its run failed or stopped responding', () => {
  assert.deepEqual(backIn(['pr:a/b#1', 'pr:a/b#2'], ['pr:a/b#1']), ['pr:a/b#2'])
  const aside = ['pr:a/b#2']
  assert.equal(backIn(aside, ['pr:a/b#1']), aside)
})
test('the entries come from the same list as the Inbox', () => {
  const p = { id: ID, repo: 'acme/app', number: 12, title: 'Export', status: 'new', updatedAt: '2026-01-10T12:00:00Z', flow: { state: 'idle' } } as never // prettier-ignore
  assert.deepEqual(says(told(), told(entriesOf([p], []))), ['waits: #12: To review'])
})
test('a run you started that was cut for good is told as well, with that word', () => {
  const loose = run({ id: 'run:2', work: undefined, task: 'Plan', title: 'Split the export', asked: { by: 'you' } })
  const cut = { ...loose, ended: 'interrupted' as const, endedAt: failed.endedAt }
  assert.deepEqual(says(told([], [loose]), told([], [cut])), ['failed: Plan was interrupted'])
})
