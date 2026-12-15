import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Offered } from './contract.ts'
import {
  build,
  movesOf,
  orderOf,
  outdated,
  plain,
  promptOf,
  startable,
  type Member,
  type StackGo,
  type StackStep,
} from './stackOffer.ts'

const way = (
  title: string,
  steps: [string, string][],
  by: 'agent' | 'concierge' = 'agent',
  recommended = false,
): Offered => ({
  title,
  by,
  ...(recommended && { recommended }),
  steps: steps.map(([act, text], i) => ({ act: act as 'agent', need: 'must', text, id: `${title}:${i}` })),
})
const M: Member[] = [
  {
    pr: 10,
    id: 'o/r#10',
    title: 'bottom',
    directions: [
      way('Fix CI on #10', [['action', 'Fix CI on #10']], 'concierge', true),
      way('Publish', [
        ['agent', 'Draft'],
        ['publish', 'Push #10'],
      ]),
    ],
  },
  {
    pr: 11,
    id: 'o/r#11',
    title: 'top',
    directions: [way('Fix CI on #11', [['action', 'Fix CI on #11']], 'concierge', true)],
  },
]

test('the model reads every step under its id', () => {
  assert.match(promptOf(M), /10:1:1 \[publish, must\] Push #10/)
})

test('an arrangement becomes directions: sources as chips, order from what each step comes after', () => {
  const [d] = build(M, {
    directions: [
      {
        title: 'Fix CI bottom up',
        recommended: true,
        steps: [
          { text: 'Fix CI on #10', use: ['10:0:0'], after: [] },
          { text: 'Fix CI on #11', use: ['11:0:0'], after: [0] },
          { text: 'Check the stack still links', use: [], after: [0, 1] },
          { text: 'ghost', use: ['99:0:0'], after: [] },
        ],
      },
    ],
  })
  const s = d.steps as StackStep[]
  assert.equal(s.length, 3) // the step whose only id is unknown is dropped
  assert.deepEqual(
    s.map((x) => x.order),
    [1, 2, 3],
  )
  assert.deepEqual(s[1].from, [{ pr: 11, text: 'Fix CI on #11' }])
  assert.equal(s[0].act, 'action')
  assert.equal(s[2].act, 'agent')
  assert.equal(s[2].from, undefined)
  assert.equal(s[1].after, 'Fix CI on #10')
  assert.deepEqual(
    movesOf(M, s[1].from).map((x) => [x.pr, x.m.text]),
    [['o/r#11', 'Fix CI on #11']],
  )
})

test('steps that wait on nothing share an order: they run together', () => {
  assert.deepEqual(orderOf([{}, {}, { waits: [0, 1] }]), [1, 1, 2])
  assert.deepEqual(orderOf([{ waits: [1] }, { waits: [0] }]).length, 2) // a loop ends, whatever it says
})

test("with no model: each PR's recommended way, one PR after the other", () => {
  const [d] = plain(M),
    s = d.steps as StackStep[]
  assert.deepEqual(
    s.map((x) => x.text),
    ['#10: Fix CI on #10', '#11: Fix CI on #11'],
  )
  assert.deepEqual(
    s.map((x) => x.order),
    [1, 2],
  )
})

test('a go starts what waits on nothing, holds what waits, and never two steps on one PR', () => {
  const st = (state: string, pr: string, waits: number[] = []) => ({
    i: 0,
    act: 'agent' as const,
    text: pr,
    state,
    waits,
    moves: [{ pr, m: { act: 'agent' as const, need: 'must' as const, text: 'x' } }],
  })
  const g = {
    id: 'g',
    dir: 'd',
    at: '',
    anchor: 'a',
    results: [],
    steps: [st('held', 'a'), st('held', 'b'), st('held', 'a'), st('held', 'c', [0])],
  } as unknown as StackGo
  assert.deepEqual(startable(g), { start: [0, 1], fail: [] })
  g.steps[0].state = 'failed'
  g.steps[1].state = 'running'
  assert.deepEqual(startable(g), { start: [2], fail: [3] })
})

test('a PR stops offering a step: the plan keeps the rest and lists that step as outdated', () => {
  const ds = build(M, {
    directions: [
      {
        title: 'Fix CI bottom up',
        recommended: true,
        steps: [
          { text: 'Fix CI on #10', use: ['10:0:0'], after: [] },
          { text: 'Fix CI on #11', use: ['11:0:0'], after: [0] },
        ],
      },
    ],
  })
  assert.deepEqual(outdated(M, ds), { dirs: ds, gone: [] })
  const now = [{ ...M[0], directions: [M[0].directions[1]] }, M[1]] // #10 went green on GitHub: its Fix CI is no longer offered
  const r = outdated(now, ds),
    s = r.dirs[0].steps as StackStep[]
  assert.deepEqual(
    s.map((x) => [x.text, x.order, x.waits]),
    [['Fix CI on #11', 1, undefined]],
  )
  assert.match(r.gone[0].why, /#10 no longer offers/)
})
