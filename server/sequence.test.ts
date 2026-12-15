import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardOf } from './card.ts'
import { flowAsk, flowOf } from './sequence.ts'
import { cardsOf } from './next.ts'

const good = {
  actors: ['Caller', 'Brain', 'Calendar'],
  before: [
    { from: 0, to: 1, say: 'asks for prep' },
    { from: 1, to: 2, say: 'lists meetings', mark: 'bad', end: 'came back to the same meeting' },
  ],
  now: [
    { from: 0, to: 1, say: 'asks for prep' },
    { from: 1, to: 1, say: 'skips done ones', mark: 'new', step: 1 },
    { from: 1, to: 2, say: 'lists today meetings', mark: 'changed', end: 'meeting prepared' },
  ],
}

test('a good flow is kept as it is', () => {
  const f = flowOf(good, 3)!
  assert.deepEqual(f.actors, ['Caller', 'Brain', 'Calendar'])
  assert.equal(f.before!.length, 2)
  assert.equal(f.now.length, 3)
  assert.equal(f.now[1].step, 1)
  assert.equal(f.before![1].mark, 'bad')
})
test('malformed flows are dropped, silently', () => {
  for (const bad of [
    undefined,
    null,
    'x',
    3,
    [],
    {},
    { actors: ['A'], now: [{ from: 0, to: 0, say: 'x' }] },
    { actors: ['A', 'a'], now: [{ from: 0, to: 1, say: 'x' }] },
    { actors: ['A', 'B'], now: [] },
    { actors: ['A', 'B'], now: [{ from: 0, to: 5, say: 'x' }] },
    { actors: ['A', 'B'], now: [{ from: 0, to: 1 }] },
    { actors: 'AB', now: [] },
  ])
    assert.equal(flowOf(bad), undefined)
})
test('counts and lengths are clamped: 4 actors, 8 messages a side, 4 words, 14 characters, 5 words of end', () => {
  const f = flowOf({
    actors: ['One', 'Two', 'Three', 'Four', 'Five', 'A very long actor name indeed'],
    before: Array.from({ length: 12 }, () => ({ from: 0, to: 1, say: 'a b c d e f g' })),
    now: Array.from({ length: 12 }, (_, i) => ({
      from: 0,
      to: 3,
      say: 'a b c d e f g',
      end: 'one two three four five six seven',
      mark: i ? 'weird' : 'new',
    })),
  })!
  assert.equal(f.actors.length, 4)
  assert.equal(f.before!.length, 8)
  assert.equal(f.now.length, 8)
  assert.equal(f.now[0].say, 'a b c d')
  assert.equal(f.now[0].mark, 'new')
  assert.equal(f.now[1].mark, undefined)
  assert.equal(f.now[7].end, 'one two three four five')
  assert.equal(f.now[0].end, undefined) // only the last says how it ended
  assert.ok(
    flowOf({ actors: ['A very long actor name indeed', 'B'], now: [{ from: 0, to: 1, say: 'x' }] })!.actors[0].length <=
      14,
  )
  assert.equal(
    flowOf({
      actors: ['A', 'B'],
      now: [
        { from: 0, to: 4, say: 'x' },
        { from: 1, to: 0, say: 'y' },
      ],
    })!.now.length,
    1,
  ) // out of range: that message goes, the flow stays
})
test('a before mark is only bad, a now mark only new or changed; a step must lie in the points', () => {
  const f = flowOf(
    {
      actors: ['A', 'B'],
      before: [{ from: 0, to: 1, say: 'x', mark: 'new' }],
      now: [{ from: 0, to: 1, say: 'y', mark: 'bad', step: 7 }],
    },
    3,
  )!
  assert.equal(f.before![0].mark, undefined)
  assert.equal(f.now[0].mark, undefined)
  assert.equal(f.now[0].step, undefined)
})
test('the agent card keeps a good flow and loses a bad one without losing the card', () => {
  const block = (flow: unknown) => ({
    cards: { understanding: { status: 's', points: [{ text: 'One.' }, { text: 'Two.' }], edges: [], flow } },
  })
  assert.equal(cardsOf(block(good)).understanding!.flow!.now.length, 3)
  const bad = cardsOf(block({ actors: 'no' }))
  assert.equal(bad.understanding!.points.length, 2)
  assert.equal(bad.understanding!.flow, undefined)
  assert.equal(
    cardsOf({ cards: { understanding: { status: 's', points: [{ text: 'One.' }], edges: [] } } }).understanding!.flow,
    undefined,
  ) // an old card: none
})
test('the quick card counts its steps from 0: its flow points one further into the card', () => {
  const v = cardOf('understanding', { status: 's', long: '', flow: flowOf(good)! })
  assert.equal(v.flow!.now[1].step, 2)
  assert.equal(cardOf('understanding', { status: 's', long: '' }).flow, undefined)
})
test('the prompts that write the card ask for it, in its limits', async () => {
  for (const unit of ['point', 'step'] as const) {
    const t = flowAsk(unit)
    for (const w of [
      'flow',
      'actors',
      'before',
      'now',
      '14 characters',
      '4 words',
      '5 words',
      'marked "bad"',
      'mark "new" or "changed"',
      'at most 8',
      unit,
    ])
      assert.ok(t.includes(w), w)
  }
  const { readFileSync } = await import('node:fs')
  assert.ok(readFileSync(new URL('./discussions.ts', import.meta.url), 'utf8').includes("flowAsk('step')"))
  assert.ok(readFileSync(new URL('./next.ts', import.meta.url), 'utf8').includes("flowAsk('point')"))
})
