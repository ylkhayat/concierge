import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Past } from '../../../server/agentHistory.ts'
import { byWork, dayTime, endState, endWords, span, thisWeek, workState } from './past.ts'

const NOW = Date.now()
const run = (key: string, kind: Past['kind'], id: string, o: Partial<Past> = {}): Past => ({
  key,
  kind,
  id,
  ref: id,
  title: id,
  task: 'Revise',
  ended: 'done',
  at: new Date(NOW - 60_000).toISOString(),
  ...o,
})

test('the runs of one piece of work are under it, its latest first, in the order of each one’s latest', () => {
  const w = byWork([run('a', 'pr', '1'), run('b', 'ticket', 'T'), run('c', 'pr', '1')])
  assert.deepEqual(
    w.map((x) => [x.latest.key, x.runs.length, x.alone]),
    [
      ['a', 2, false],
      ['b', 1, false],
    ],
  )
})

test('an answer of the guide, and a run for no work, stand alone', () => {
  const w = byWork([run('g1', 'guide', 'x'), run('g2', 'guide', 'x'), run('o1', 'other', 'o1')])
  assert.deepEqual(
    w.map((x) => x.alone),
    [true, true, true],
  )
})

test('what a run left waits for you only on the latest run, and only while the work still says so', () => {
  const p = run('a', 'pr', '1', { left: { fixes: 1, replies: 2 }, now: 'publish' })
  assert.equal(endState(p), 'publish')
  assert.equal(endState(p, false), 'done')
  assert.equal(endState({ ...p, now: 'reviewers' }), 'done')
  assert.equal(endWords(p), 'ended with fixes and replies held')
  assert.equal(endState(run('a', 'pr', '1', { ended: 'interrupted' })), 'cut')
  assert.equal(endState(run('a', 'pr', '1', { ended: 'cancelled' })), 'stopped')
  assert.equal(workState({ latest: { ...p, now: 'merged' }, runs: [p], alone: false }), 'merged')
  assert.equal(workState({ latest: run('b', 'ticket', 'T', { ended: 'failed' }), runs: [], alone: false }), 'failed')
})

test('times in words', () => {
  assert.deepEqual([400, 48_000, 192_000, 180_000, 840_000, 3_840_000].map(span), [
    '1 s',
    '48 s',
    '3 min 12 s',
    '3 min',
    '14 min',
    '1 h 04 min',
  ])
  assert.match(dayTime(new Date(NOW).toISOString(), NOW), /^today \d\d:\d\d$/)
  assert.equal(thisWeek([run('a', 'pr', '1'), run('b', 'pr', '1', { at: '2020-01-01T00:00:00Z' })], NOW), 1)
})
