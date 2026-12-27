import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Run } from '../agents/agentRows.ts'
import { clockOf, doingWords, hereOf, targetOf, trailAdd, watchOf } from './watch.ts'

const run = (key: string, o: Partial<Run> = {}): Run => ({
  key,
  kind: 'pr',
  id: key,
  label: `#${key.split('#')[1]} x`,
  state: 'running',
  tasks: 0,
  ended: 0,
  since: new Date(Date.parse('2026-12-01T10:00:00Z') + Number(key.split('#')[1]) * 1000).toISOString(),
  ...o,
})

test('targets: a PR run is its page, a ticket run is its ticket, other work has none', () => {
  assert.deepEqual(targetOf(run('a/b#104')), { key: 'a/b#104', label: 'PR 104', go: 'pr', id: 'a/b#104' })
  assert.equal(targetOf({ kind: 'exec', id: 'AI-1114', label: 'AI-1114: Paused member' })?.key, 'AI-1114')
  assert.equal(targetOf({ kind: 'exec', id: 'run-1', label: 'Stack pass: x' }), undefined)
  // a planner at work is the agent of its plan's page (plans/dock.ts planKey)
  assert.deepEqual(targetOf({ kind: 'plan', id: 'p1', label: 'Seat pausing' }), {
    key: 'plan:p1',
    label: 'Seat pausing',
    go: 'plan',
    id: 'p1',
  })
})
test('plain words for what a run is doing', () => {
  assert.equal(doingWords({ state: 'running', doing: 'Reviewing' }), 'reading the diff')
  assert.equal(doingWords({ state: 'running', doing: 'Running tests' }), 'running checks')
  assert.equal(doingWords({ state: 'queued' }), 'waiting for a machine')
  assert.equal(doingWords({ state: 'running', doing: 'Reviewing' }, true), 'waiting for you')
  assert.equal(doingWords({ state: 'running' }), 'working')
  assert.ok(doingWords({ state: 'running', doing: 'Looking into a very very long thing that goes on' }).length <= 32)
})
test("the page you are on is not in the strip; finished, side and parent runs are not; three at most, then '+N more'", () => {
  const runs = [
    run('a/b#104'),
    run('a/b#105'),
    run('a/b#106', { state: 'done' }),
    run('a/b#107', { parent: 'a/b#105' }),
    run('a/b#108', { role: 'side' }),
    run('a/b#109'),
    run('a/b#110'),
    run('a/b#111'),
  ]
  const w = watchOf(runs, 'a/b#104')
  assert.deepEqual(
    w.lines.map((l) => l.label),
    ['PR 105', 'PR 109', 'PR 110'],
  )
  assert.equal(w.more, 1)
  assert.deepEqual(watchOf([run('a/b#104')], 'a/b#104'), { lines: [], more: 0 })
  assert.deepEqual(watchOf(undefined, undefined), { lines: [], more: 0 })
})
test('a run that asks is "waiting for you"; one target per page; the oldest first', () => {
  const w = watchOf([run('a/b#9'), run('a/b#2')], undefined, { asks: new Set(['a/b#9']) })
  assert.deepEqual(
    w.lines.map((l) => [l.label, l.words]),
    [
      ['PR 2', 'working'],
      ['PR 9', 'waiting for you'],
    ],
  )
})
test("the page's own run, for the status slot", () => {
  assert.equal(hereOf([run('a/b#104', { doing: 'Reviewing' })], 'a/b#104')?.words, 'reading the diff')
  assert.equal(hereOf([run('a/b#104', { state: 'done' })], 'a/b#104'), undefined)
  assert.equal(hereOf([run('a/b#104')], undefined), undefined)
})
test('the trail keeps the last three words, never the same twice in a row', () => {
  let t: string[] | undefined
  for (const w of ['a', 'a', 'b', 'c', 'd']) t = trailAdd(t, w)
  assert.deepEqual(t, ['b', 'c', 'd'])
})
test('the clock', () => {
  assert.equal(clockOf(42_000), '0:42')
  assert.equal(clockOf(61_000), '1:01')
  assert.equal(clockOf(3_725_000), '1:02:05')
  assert.equal(clockOf(-5), '0:00')
})
