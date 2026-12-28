import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pressedOf } from './verb.ts'
import { isLeft, snoozeChoices, type Left } from './away.ts'

test('snooze offers until it changes, tomorrow at nine and Monday at nine', () => {
  const wed = snoozeChoices(new Date(2026, 0, 7, 15, 20))
  assert.deepEqual(
    wed.map((c) => c.id),
    ['change', 'tomorrow', 'monday'],
  )
  assert.equal(wed[0].until, undefined)
  assert.equal(new Date(wed[1].until!).getTime(), new Date(2026, 0, 8, 9).getTime())
  assert.equal(new Date(wed[2].until!).getTime(), new Date(2026, 0, 12, 9).getTime())
  // on a Sunday tomorrow is Monday: said once
  assert.deepEqual(
    snoozeChoices(new Date(2026, 0, 11, 9, 0)).map((c) => c.id),
    ['change', 'tomorrow'],
  )
})

test('the line a row left stands from the press until the list knows, and while it is away', () => {
  const l: Left = { says: 'Set aside', title: 't', ref: '#1' }
  assert.equal(isLeft(undefined, true, 0), false)
  assert.equal(isLeft(l, true, 0), true) // on its way
  assert.equal(isLeft({ ...l, done: 1000 }, true, 2000), true) // the list has a moment to say it
  assert.equal(isLeft({ ...l, done: 1000 }, true, 9000), false) // it is back, from another page
  assert.equal(isLeft({ ...l, done: 1000 }, false, 9000), true)
})

test('what a press came to is over once the row stands otherwise', () => {
  const done = { phase: 'done', was: 'threads' } as const
  assert.equal(pressedOf(done, 'threads'), done)
  assert.equal(pressedOf(done, 'working').phase, 'rest')
  assert.equal(pressedOf({ phase: 'pending', was: 'threads' }, 'working').phase, 'pending')
  assert.equal(pressedOf(undefined, 'threads').phase, 'rest')
})
