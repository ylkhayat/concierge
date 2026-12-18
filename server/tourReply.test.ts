import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asksForTour } from './lanes.ts'
import { answerFromTour, TOUR_ACTION, tourReplyOf } from './tourReply.ts'
import type { Overlay } from './explain.ts'

const overlay = (over: Partial<Overlay> = {}) =>
  ({
    headSha: 'h1',
    business: { headline: 'Retries are capped', what: 'w' },
    tour: {
      overview: { what: 'It stops a loop that never ended', why: 'y', who: 'z' },
      steps: [
        { title: 'The cap', kind: 'core', what: 'A limit of five tries', paths: [] },
        { title: 'Tests', kind: 'tests', paths: [] },
      ],
      outOfScope: [],
    },
    ...over,
  }) as unknown as Overlay

test('plain asks for the tour are recognised; a question about one part is not', () => {
  for (const t of [
    'walk me through it',
    'Can you walk me through it?',
    'give me a tour',
    'give me a summary',
    'help me understand',
    'please take me through this',
    'hey, summarize the PR',
    'guide me through it',
  ])
    assert.equal(asksForTour(t), true, t)
  for (const t of [
    'walk me through the retry logic',
    'help me understand why the cap is five',
    'fix the retry',
    'what does this do?',
    'give me a tour of the auth middleware',
  ])
    assert.equal(asksForTour(t), false, t)
})

test('the stored tour answers at once: its gist, its first step, the action that opens it', () => {
  const said: { reply: string; actions: unknown[] }[] = []
  const done = answerFromTour(
    'walk me through it',
    { headSha: 'h1' },
    overlay(),
    (reply, actions) => (said.push({ reply, actions }), true),
  )
  assert.equal(done, true)
  assert.match(said[0].reply, /^Retries are capped\. It stops a loop that never ended\./)
  assert.match(said[0].reply, /Start with The cap: A limit of five tries\. 2 steps in all\./)
  assert.deepEqual(said[0].actions, [TOUR_ACTION])
  assert.equal(TOUR_ACTION.kind, 'tour')
})

test('no stored tour, a stale one, another ask, or a busy discussion: it falls back to the run', () => {
  const say = () => true
  assert.equal(answerFromTour('walk me through it', { headSha: 'h1' }, undefined, say), false)
  assert.equal(answerFromTour('walk me through it', { headSha: 'h2' }, overlay(), say), false) // explained at another head
  assert.equal(answerFromTour('walk me through it', undefined, overlay(), say), false) // not a single PR
  assert.equal(answerFromTour('why is it five?', { headSha: 'h1' }, overlay(), say), false)
  assert.equal(tourReplyOf(overlay({ tour: { steps: [], outOfScope: [] } }), 'h1'), undefined)
  assert.equal(
    answerFromTour('walk me through it', { headSha: 'h1' }, overlay(), () => false),
    false,
  ) // busy: say refused
})
