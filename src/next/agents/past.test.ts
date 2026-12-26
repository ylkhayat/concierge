import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Past } from '../../../server/agentHistory.ts'
import { byWork } from './past.ts'

const run = (key: string, kind: Past['kind'], id: string, costUsd?: number): Past => ({
  key,
  kind,
  id,
  ref: id,
  title: id,
  what: 'reply',
  ended: 'done',
  at: '2026-01-01T00:00:00Z',
  costUsd,
})

test('byWork: the runs of one pull request are one entry, its latest first, their cost added', () => {
  const w = byWork([run('a', 'pr', '1', 0.5), run('b', 'ticket', 'T', undefined), run('c', 'pr', '1', 0.25)])
  assert.deepEqual(
    w.map((x) => [x.latest.key, x.runs.length, x.costUsd]),
    [
      ['a', 2, 0.75],
      ['b', 1, undefined],
    ],
  )
})

test('byWork: each answer of the guide stays its own entry', () => {
  assert.equal(byWork([run('g1', 'guide', 'x'), run('g2', 'guide', 'x')]).length, 2)
})
