import assert from 'node:assert/strict'
import test from 'node:test'
import { gistOf, needsOf, roundsOf, severityOf, wrongOf } from './brief.ts'

const bot =
  'MEDIUM Separate from the missing-history bug: asked = left0 once at the top of the loop, so a pause that ends mid-cycle is counted twice. The proration should read the pause window instead.'
const human = 'Why not reuse the proration helper here?'
const suggestion = 'Round after summing, not per line.\n```suggestion\nconst total = round(lines.reduce(add, 0))\n```'
const nit = 'nit: typo in the comment, `prorration`.'

test('severity: a leading word in any common form, taken off the text; none when the word is just the start of a sentence', () => {
  assert.deepEqual(severityOf(bot).sev, 'medium')
  assert.ok(severityOf(bot).rest.startsWith('Separate from'))
  assert.equal(severityOf('**High**: the guard is skipped').sev, 'high')
  assert.equal(severityOf('[nit] spacing').sev, 'nit')
  assert.equal(severityOf('P1: this drops data').sev, 'high')
  assert.equal(severityOf(nit).sev, 'nit')
  assert.equal(severityOf('Low latency matters here, keep the cache').sev, undefined) // a sentence that starts with the word
  assert.equal(severityOf(human).sev, undefined)
})

test('gist: the first clause, whole, cut at a word (never one word alone), no code marks', () => {
  assert.equal(gistOf(bot), 'Separate from the missing-history bug')
  assert.equal(
    gistOf('LOW Small follow-on: name this rate, a bare 0.5 says nothing.'),
    'Name this rate, a bare 0.5 says nothing',
  )
  assert.equal(gistOf(human), 'Why not reuse the proration helper here')
  assert.equal(gistOf(suggestion), 'Round after summing, not per line')
  assert.equal(gistOf(nit), 'Typo in the comment, prorration')
  assert.equal(
    gistOf('This makes the invoice total drift by a cent on every long invoice with many seats'),
    'This makes the invoice total drift by a…'.replace(' by a…', '…'),
  )
})

test("what's wrong: one or two whole sentences, no severity, no code", () => {
  assert.equal(
    wrongOf(bot),
    'Separate from the missing-history bug: asked = left0 once at the top of the loop, so a pause that ends mid-cycle is counted twice. The proration should read the pause window instead.',
  )
  assert.equal(
    wrongOf(bot, { gist: gistOf(bot), need: needsOf(bot)?.text }),
    'Asked = left0 once at the top of the loop, so a pause that ends mid-cycle is counted twice.',
  )
  assert.equal(wrongOf(suggestion), 'Round after summing, not per line.')
  assert.equal(wrongOf(nit), 'typo in the comment, prorration.')
})

test('what it needs: the suggestion, else their own ask, else our draft, else the fix; nothing when none says', () => {
  assert.deepEqual(needsOf(suggestion), { text: 'Use the suggested lines', from: 'suggestion' })
  assert.deepEqual(needsOf(bot), { text: 'The proration should read the pause window instead.', from: 'reviewer' })
  assert.deepEqual(needsOf(human, { draft: 'It rounds per line on purpose. Finance asked for it.' }), {
    text: 'It rounds per line on purpose.',
    from: 'draft',
  })
  assert.deepEqual(needsOf(human, { fix: 'fix(billing): reuse prorate()' }), {
    text: 'fix(billing): reuse prorate()',
    from: 'fix',
  })
  assert.equal(needsOf(nit), undefined)
})

test('rounds: every turn but a draft, at least one', () => {
  assert.equal(roundsOf([{ kind: 'asked' }]), 1)
  assert.equal(roundsOf([{ kind: 'asked' }, { kind: 'drafted' }, { kind: 'marked' }, { kind: 'reviewer' }]), 3)
  assert.equal(roundsOf([]), 1)
})
