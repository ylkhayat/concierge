// The Concierge cursor without a screen: what it may point at (pick.ts), question or instruction, and its state (cursor.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCursor } from './cursor.ts'
import { asks, instructs, MAX, pick } from './pick.ts'

test('what is asked and what is told: by rule, politeness aside', () => {
  for (const q of [
    'why is lean so low?',
    'what holds its score back',
    'how does this version compare to v2',
    'is it worth splitting?',
    'can you explain the radar',
    'tell me what the findings mean',
    'warum ist das so teuer',
  ]) {
    assert.equal(asks(q), true, q)
    assert.equal(instructs(q), false, q)
  }
  for (const i of [
    'shorten it',
    'can you shorten the intro?',
    'please move everything about crit into its own skill',
    'i want you to remove the crit part',
    "let's split this",
    'fix the missing references',
  ]) {
    assert.equal(instructs(i), true, i)
    assert.equal(asks(i), false, i)
  }
  assert.equal(instructs('the examples matter'), false)
  assert.equal(asks('the examples matter'), false)
})
test('the places sent: the page’s own ids kept, the same words once, the order of the page', () => {
  const { sent, index } = pick([
    { kind: 'menu', text: 'Inbox', rank: 3, opens: true },
    { kind: 'score', id: 'score:lean', text: 'Lean 28:  too   long', rank: 0 },
    { kind: 'row', text: 'v2', rank: 1 },
    { kind: 'row', text: 'v2', rank: 1 },
    { kind: 'row', text: '  ', rank: 1 },
    { kind: 'row', id: 'bad id!', text: 'x', rank: 0 },
  ])
  assert.deepEqual(sent, [
    { at: 'p0', what: 'menu: Inbox', open: true },
    { at: 'score:lean', what: 'score: Lean 28: too long' },
    { at: 'p2', what: 'row: v2' },
    { at: 'p5', what: 'row: x' },
  ])
  assert.deepEqual(index, [0, 1, 2, 5])
})
test('no room for all: the open page before the list beside it, the menu last', () => {
  const list = Array.from({ length: MAX }, (_, i) => ({ kind: 'row', text: `list ${i}`, rank: 2 }))
  const { sent } = pick([{ kind: 'menu', text: 'Work', rank: 3 }, ...list, { kind: 'row', text: 'open page', rank: 1 }])
  assert.equal(sent.length, MAX)
  assert.equal(sent.at(-1)?.what, 'row: open page')
  assert.ok(!sent.some((s) => s.what === 'menu: Work'))
})
test('it thinks, walks and leaves; stopped while it thinks, the question is stopped', () => {
  const c = createCursor()
  let stopped = 0
  c.think({ ask: 'q', stop: () => stopped++ })
  c.rest()
  assert.equal(c.get().phase, 'off')
  assert.equal(stopped, 0)
  c.think({ ask: 'q', stop: () => stopped++ })
  assert.equal(c.close(), true)
  assert.equal(stopped, 1)
  assert.equal(c.close(), false)
  c.play({
    steps: [
      { at: 'a', say: '1' },
      { at: 'b', say: '2' },
    ],
    find: () => undefined,
  })
  c.rest() // (an answer that came late does not end a walk)
  c.act({ do: 'input' })
  let s = c.get()
  assert.ok(s.phase === 'tour' && s.mode === 'paused')
  c.act({ do: 'resume' })
  c.act({ do: 'dwell' })
  c.act({ do: 'dwell' })
  s = c.get()
  assert.ok(s.phase === 'tour' && s.i === 1 && s.mode === 'done')
  c.play({ steps: [], find: () => undefined })
  assert.equal(c.get(), s)
})
