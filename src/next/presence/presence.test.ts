import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attend,
  can,
  cueOf,
  dwellLeft,
  GRACE_MS,
  LOOK,
  next,
  NEXT,
  PHASES,
  placeOf,
  settle,
  settledOf,
  waitOf,
  type Event,
  type Phase,
} from './presence.ts'

const EVENTS = [...new Set(PHASES.flatMap((p) => Object.keys(NEXT[p]) as Event[]))]

test('every phase can be reached from arriving, and gone is the end', () => {
  const seen = new Set<Phase>(['arriving'])
  for (let grew = true; grew;) {
    grew = false
    for (const p of [...seen])
      for (const e of EVENTS)
        if (!seen.has(next(p, e))) {
          seen.add(next(p, e))
          grew = true
        }
  }
  assert.deepEqual([...seen].sort(), [...PHASES].sort())
  for (const e of EVENTS) assert.equal(next('gone', e), 'gone')
})

test('nothing is stuck: every phase but gone can be stopped, and says what ends it', () => {
  for (const p of PHASES.filter((x) => x !== 'gone')) {
    assert.ok(can(p, 'stop'), `${p} cannot be stopped`)
    assert.ok(LOOK[p].leaves, `${p} does not say what ends it`)
  }
})

test('an event a phase has no line for changes nothing', () => {
  assert.equal(next('asks', 'work'), 'asks') // it waits for you: it does not carry on by itself
  assert.equal(next('failed', 'seen'), 'failed') // a failure is not gone because you looked at it
  assert.equal(next('queued', 'ask'), 'queued')
})

test('only work loops: a phase that waits on you, or ended, stands still', () => {
  for (const p of PHASES) {
    const { tone, motion } = LOOK[p]
    if (motion === 'breathe') assert.equal(tone, 'run', `${p} moves without working`)
  }
  assert.equal(LOOK.asks.motion, 'still')
  assert.equal(LOOK.asks.tone, 'wait')
})

test('the row is home: only the agent you are on is marked on the page, and only at a place it has', () => {
  for (const p of PHASES) assert.ok(placeOf(p, false) !== 'spot', `${p}, not focused, is on the page`)
  assert.equal(placeOf('working', true), 'spot')
  assert.equal(placeOf('asks', true), 'spot')
  assert.equal(placeOf('working', true, false), 'row') // nothing on this page is what it works on
  assert.equal(placeOf('thinking', true), 'row')
  assert.equal(placeOf('arriving', false), 'row')
  assert.equal(placeOf('gone', true), 'nowhere')
})

test('a change is one change in place and one mark at most', () => {
  assert.deepEqual(cueOf(undefined, { phase: 'arriving', focused: false }), { move: 'appear' })
  // (it already stood there when the page opened: nothing plays)
  assert.deepEqual(cueOf(undefined, { phase: 'working', focused: false }), {})
  assert.deepEqual(cueOf({ phase: 'arriving', focused: false }, { phase: 'thinking', focused: false }), {})
  // you go to an agent at work: the page marks its spot; you leave it: the mark goes
  assert.deepEqual(cueOf({ phase: 'working', focused: false }, { phase: 'working', focused: true }), { move: 'show' })
  assert.deepEqual(cueOf({ phase: 'working', focused: true }, { phase: 'working', focused: false }), { move: 'hide' })
  // it asks while you are elsewhere: the mark, and nothing on the page
  assert.deepEqual(cueOf({ phase: 'working', focused: false }, { phase: 'asks', focused: false }), { mark: 'call' })
  assert.deepEqual(cueOf({ phase: 'working', focused: true }, { phase: 'asks', focused: true }), {
    move: 'shift',
    mark: 'call',
  })
  assert.deepEqual(cueOf({ phase: 'working', focused: true }, { phase: 'done', focused: true }), {
    move: 'hide',
    mark: 'ok',
  })
  assert.deepEqual(cueOf({ phase: 'done', focused: true }, { phase: 'gone', focused: true }), { move: 'leave' })
  // nothing changed: nothing is said again
  assert.deepEqual(cueOf({ phase: 'asks', focused: false }, { phase: 'asks', focused: false }), {})
})

test('focus is at once; a look settles only when you stay', () => {
  let a = attend(undefined, 'a', 0)
  assert.deepEqual(a, { on: 'a', since: 0, settled: false })
  // walking past three agents, a second apart: none of them is settled on
  for (const [k, t] of [
    ['b', 1000],
    ['c', 2000],
    ['d', 3000],
  ] as const) {
    a = settle(a, t)
    assert.equal(a.settled, false)
    a = attend(a, k, t)
  }
  assert.equal(settle(a, 3000 + GRACE_MS - 1).settled, false)
  a = settle(a, 3000 + GRACE_MS)
  assert.equal(a.settled, true)
  // going to what you are on starts nothing again
  assert.equal(attend(a, 'd', 99_999), a)
  assert.equal(settle(a, 99_999), a)
})

test('the dwell drains from 1 to 0', () => {
  const a = attend(undefined, 'a', 1000)
  assert.equal(dwellLeft(a, 1000), 1)
  assert.equal(dwellLeft(a, 1000 + GRACE_MS / 2), 0.5)
  assert.equal(dwellLeft(a, 1000 + GRACE_MS * 2), 0)
  assert.equal(dwellLeft(a, 0), 1)
  assert.equal(dwellLeft(a, 1500, 0), 0)
})

test('a settled look reads an ending, opens a question or a reason, and does nothing to work going on', () => {
  assert.deepEqual(settledOf('asks'), { open: 'question' })
  assert.deepEqual(settledOf('failed'), { open: 'reason' })
  assert.deepEqual(settledOf('done'), { event: 'seen' })
  for (const p of ['arriving', 'queued', 'thinking', 'working', 'gone'] as const) assert.equal(settledOf(p), undefined)
  // (what it asks for is an event the phase has)
  assert.ok(can('done', 'seen'))
})

test('words for the agent you are on go at once; routed words wait the grace', () => {
  assert.equal(waitOf('focused'), 0)
  assert.equal(waitOf('routed'), GRACE_MS)
})
