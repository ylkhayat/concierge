import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stepGroups, stepsSay, waysOrder } from './ways.ts'

const acts = (...a: string[]) => a.map((act) => ({ act })) as { act: 'agent' }[]

test('a way’s steps are said by kind, each once with how many, in the order each first appears', () => {
  const g = stepGroups(acts('agent', 'agent', 'job', 'agent', 'watch', 'job', 'publish'))
  assert.deepEqual(
    g.map((x) => [x.act, x.at]),
    [
      ['agent', [0, 1, 3]],
      ['job', [2, 5]],
      ['watch', [4]],
      ['publish', [6]],
    ],
  )
  assert.equal(
    stepsSay(acts('agent', 'agent', 'job', 'agent', 'publish'), (a) => a),
    'agent ×3 · job · publish',
  )
})

test('a decision is never folded into another: each is a question to open', () => {
  assert.deepEqual(
    stepGroups(acts('decide', 'agent', 'decide')).map((x) => x.at),
    [[0], [1], [2]],
  )
})

test('while a go runs a kind says how far it is: failed over running over done', () => {
  const go = {
    steps: [
      { i: 0, state: 'done' },
      { i: 1, state: 'running' },
      { i: 2, state: 'done' },
      { i: 3, state: 'failed' },
    ],
  } as never
  const g = stepGroups(acts('agent', 'agent', 'job', 'watch', 'publish'), go)
  assert.deepEqual(
    g.map((x) => [x.act, x.done, x.state]),
    [
      ['agent', 1, 'running'],
      ['job', 1, 'done'],
      ['watch', 0, 'failed'],
      ['publish', 0, undefined],
    ],
  )
  assert.equal(stepGroups(acts('agent'))[0].state, undefined) // no go: nothing is "done"
})

test('the way in front is the one running, else the one brought forward, else the recommended one', () => {
  const ways = [{ title: 'a' }, { title: 'b', recommended: true }, { title: 'c' }, { title: 'd' }]
  const t = (front?: string, running?: string) =>
    waysOrder(ways, front, running)
      .map((w) => w.title)
      .join('')
  assert.equal(t(), 'bacd')
  assert.equal(t('d'), 'dabc')
  assert.equal(t('d', 'c'), 'cabd')
  assert.equal(t('gone'), 'bacd')
  assert.deepEqual(waysOrder([], 'x'), [])
})
