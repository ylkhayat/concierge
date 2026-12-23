// The guides (guides.ts): each a journey with a cursor, a card and a seat of its own; one is shown, the others wait.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStage } from '../cursor/cursor.ts'
import { HUES, hueOf } from '../cursor/hue.ts'
import type { Reply, Sender } from './assistant.ts'
import { mayMove, orderOf, seat, shortOf, step, wheel, wordsOf, type Journey } from './desk.ts'
import { createGuides, MAX_GUIDES } from './guides.ts'

const never: Sender = () => new Promise<Reply>(() => undefined)
const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ at: `p${i}`, say: `step ${i + 1}` }))
const tour = (n: number) => ({ steps: steps(n), find: () => undefined })
const make = () => {
  const stage = createStage()
  return { stage, guides: createGuides(stage, { send: never, now: () => Date.parse('2026-12-23T10:00:00Z') }) }
}
const agent: Journey = {
  key: 'pr:acme/app#2224',
  kind: 'pr',
  id: 'acme/app#2224',
  label: 'PR #2224',
  run: 'acme/app#2224',
  state: 'asks',
  since: '2026-12-23T09:00:00.000Z',
}

test('a guide is a journey: a seat beside the waiting agent, its own colour, its step count', () => {
  const { stage, guides } = make()
  const g = guides.start('guide me through it', 'acme/app#2224', [hueOf(agent.id)])
  assert.equal(stage.get().phase, 'thinking') // (on the stage from its first moment)
  let s = guides.get()
  assert.deepEqual([s.seats.length, s.on, s.seats[0].kind, s.seats[0].state], [1, g.key, 'guide', 'running'])
  assert.equal(shortOf(s.seats[0]), 'Guide')
  assert.ok(HUES.includes(g.hue as (typeof HUES)[number]) && g.hue !== hueOf(agent.id)) // never the colour of the agent beside it
  assert.equal(stage.hue(), g.hue)
  g.cur.play(tour(3))
  s = guides.get()
  assert.deepEqual([shortOf(s.seats[0]), wordsOf(s.seats[0])], ['1/3', 'step 1 of 3'])
  stage.act({ do: 'next' })
  assert.equal(shortOf(guides.get().seats[0]), '2/3') // (the bubble's own count and the seat's are one state)
  // the strip: the agent keeps its seat, the guide takes the next; both are in the ring of the keys
  const all = [agent, ...guides.get().seats]
  const seats = seat([agent.key], all)
  assert.deepEqual(seats, [agent.key, g.key])
  assert.deepEqual(orderOf(seats, all), [agent.key, g.key])
  assert.deepEqual(step(orderOf(seats, all), { at: 'agent', key: agent.key }), { at: 'agent', key: g.key })
})

test('two guides and an agent: only the one shown is on the stage, the other keeps its step and waits', () => {
  const { stage, guides } = make()
  const a = guides.start('walk me through the diff', 'acme/app#2224')
  a.cur.play(tour(3))
  stage.act({ do: 'next' })
  guides.moved('app:skills') // the person goes elsewhere mid-walk: it is parked, not ended
  assert.deepEqual([guides.get().on, guides.get().seats.length, stage.get().phase], [undefined, 1, 'off'])
  assert.equal(guides.get().seats[0].state, 'queued')
  const b = guides.start('show me how skills work', 'app:skills')
  b.cur.play(tour(2))
  assert.notEqual(a.hue, b.hue)
  assert.deepEqual(
    guides.get().seats.map((s) => [s.key, shortOf(s), s.state]),
    [
      [a.key, '2/3', 'queued'],
      [b.key, '1/2', 'running'],
    ],
  )
  assert.equal(guides.get().on, b.key)
  assert.equal(stage.shown(), b.cur)
  // the keys of the cursor reach only the one shown
  stage.act({ do: 'next' })
  assert.deepEqual(guides.get().seats.map(shortOf), ['2/3', '2/2'])
  // back to the first seat: it has the stage again, where it was; the second, not yet dismissed, is done and ends
  guides.focus(a.key)
  assert.deepEqual([stage.shown(), guides.get().on], [a.cur, a.key])
  assert.deepEqual(guides.get().seats.map(shortOf), ['2/3', '2/2'])
})

test('while a guide has the page no agent moves it; when it ends the agent may again', () => {
  const { guides } = make()
  wheel.guide = undefined // (the app has one store; each test here makes its own)
  assert.ok(mayMove('acme/app#2224', 'acme/app#2224'))
  const g = guides.start('guide me', 'acme/app#2224')
  assert.ok(!mayMove('acme/app#2224', 'acme/app#2224'))
  guides.focus(undefined) // the person goes to the agent's seat: the guide waits (it is still thinking)
  assert.ok(mayMove('acme/app#2224', 'acme/app#2224'))
  assert.equal(guides.get().seats.length, 1)
  guides.stop(g.key)
  assert.deepEqual(guides.get(), { seats: [] })
})

test('a guide ends: Esc on the stage, Stop on its seat, or leaving once it has said everything', () => {
  const { stage, guides } = make()
  const a = guides.start('guide me', 'app:work')
  a.cur.play(tour(1))
  assert.equal(shortOf(guides.get().seats[0]), 'Guide') // (one step: no count, as its bubble)
  stage.close()
  assert.deepEqual([guides.get().seats.length, guides.list().length], [0, 0])
  const b = guides.start('guide me', 'app:work')
  b.cur.play(tour(2))
  stage.act({ do: 'next' })
  stage.act({ do: 'dwell' }) // the last step read: done
  guides.moved('app:skills')
  assert.equal(guides.list().length, 0)
  // the cursor opened another page itself: the guide is there now, still shown
  const c = guides.start('guide me', 'app:work')
  c.cur.play(tour(2))
  guides.moved('app:skills', true)
  assert.deepEqual([c.page, guides.get().on], ['app:skills', c.key])
})

test('no more than a few guides keep a seat: one more ends the oldest that waits', () => {
  const { guides } = make()
  const first = guides.start('one', 'app:a')
  for (const [i, p] of ['app:b', 'app:c', 'app:d'].entries()) {
    guides.moved(p)
    guides.start(`more ${i}`, p)
  }
  assert.equal(guides.list().length, MAX_GUIDES)
  assert.ok(!guides.has(first))
})
