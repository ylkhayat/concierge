import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asksToTry, brief, capOf, keepSession, modelOf } from './replyRoute.ts'

test('a small or just-used conversation is continued; a long cold one is not', () => {
  const now = Date.parse('2026-11-19T12:00:00Z')
  assert.equal(keepSession({ sessionCostBefore: 0.4 }, now), true)
  assert.equal(keepSession({ sessionCostBefore: 12, lastEndedAt: '2026-11-19T11:58:00Z' }, now), true)
  assert.equal(keepSession({ sessionCostBefore: 12, lastEndedAt: '2026-11-19T11:00:00Z' }, now), false)
  assert.equal(keepSession({ sessionCostBefore: 12 }, now), false)
})

test('routes: caps rise with the work, only an edit drops to the mid-size model', () => {
  assert.ok(capOf('answer') < capOf('edit') && capOf('edit') < capOf('change'))
  assert.equal(modelOf('edit'), 'sonnet')
  assert.equal(modelOf('change'), undefined)
})

test('the brief hands over the last report and its steps', () => {
  const b = brief({ url: 'u', title: 't', head: 'h', base: 'b', lastSaid: undefined } as never, {
    lastWords: 'did X',
    lastSteps: ['push?'],
  })
  assert.match(b, /did X/)
  assert.match(b, /1\. push\?/)
})

test('a request worded as a question goes to the agent, a plain question may be answered from the report', () => {
  assert.equal(
    asksToTry("can't you access globex dev connector and pick up the transcript from today's standup?"),
    true,
  )
  assert.equal(asksToTry('could you check the logs'), true)
  assert.equal(asksToTry('did you try the dev database?'), true)
  assert.equal(asksToTry('why did the test fail?'), false)
  assert.equal(asksToTry('did we fix that problem?'), false)
})

test('"what next?" goes to the agent for its moves, never answered from its last report', () => {
  for (const t of ['what next?', "what's next", 'give me your next moves', 'what should we do now?', 'next steps?'])
    assert.ok(asksToTry(t), t)
  assert.ok(!asksToTry('why did the eval fail?'))
})

test("a reply's own words say where it goes, at once: a question may be answered, a small act is an edit, real work a change", async () => {
  const { likelyRoute } = await import('./replyRoute.ts')
  // only asks: the last report may answer it, so nothing starts before the small model has read it
  for (const t of [
    'why did the test fail?',
    'did we fix that problem?',
    'what changed in the migration',
    'is the PR green?',
  ])
    assert.equal(likelyRoute(t), 'answer', t)
  // a short instruction that opens with a small act
  for (const t of [
    'rename foo to bar',
    'please drop the second commit',
    'push',
    'go with option B',
    'ok, do it',
    'yes',
    'rebase onto develop',
    'resolve the thread about naming',
  ])
    assert.equal(likelyRoute(t), 'edit', t)
  // real work: named as such, long, or in several parts
  for (const t of [
    'implement the retry with backoff',
    'investigate why the worker drops runs',
    'refactor the queue into its own module',
    'x'.repeat(700),
    'first this\n\nthen that\n\nand also this',
  ])
    assert.equal(likelyRoute(t), 'change', t)
  // a request worded as a question is the agent's to try, never answered for; which lane, its words don't say
  for (const t of ["can't you pull the transcript?", 'could you check the logs', 'what next?'])
    assert.notEqual(likelyRoute(t), 'answer', t)
  // nothing plain: sorted first, as before
  for (const t of ['the tests on CI', 'hmm, not like that', '']) assert.equal(likelyRoute(t), undefined, t)
  // a small act with a question in it is not taken at its first word
  assert.equal(likelyRoute('rename foo to bar, or is baz better?'), 'answer')
})
