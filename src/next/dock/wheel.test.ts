// Who gets a message (wheel.ts): the decision table, row by row, in the two languages the rules know.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guides, othersIn, tells, wheelOf, type Open } from './wheel.ts'

const names = {
  prs: [{ id: 'acme/app#2224' }, { id: 'acme/app#104' }, { id: 'acme/app#105' }],
  tickets: [{ id: 'AC-200' }],
}
const pr = (work?: string): Open => ({ kind: 'pr', ids: ['acme/app#2224'], work })
const at = (text: string, o: { open?: Open; answering?: boolean; desk?: boolean } = {}) =>
  wheelOf({ text, desk: o.desk ?? true, open: o.open, answering: !!o.answering, names })
const GUIDE = 'guide me through the most important work for the agent that’s open to review'

test('the regression: an agent waits for an answer and a guide is asked for: the guide, not the agent', () => {
  const w = at(GUIDE, { open: pr('review'), answering: true })
  assert.equal(w.to, 'guide')
  assert.equal(w.sure, true)
  assert.deepEqual(w.or, ['answer', 'desk']) // (Change still offers the answer)
  assert.equal(at(GUIDE, { open: pr('review') }).to, 'guide')
  assert.equal(at(GUIDE).to, 'guide') // (nothing open: it was routed as an instruction before)
})

test('the regression: an order typed on the Codebase map is about that repository: the guide, never held with nowhere to go', () => {
  const ask = 'Before opening any file, ask the code graph where planStack is defined and who calls it'
  assert.equal(at(ask).to, 'desk') // (anywhere else it is an instruction to route)
  const on = (text: string) => wheelOf({ text, desk: true, answering: false, names, about: true })
  assert.deepEqual([on(ask).to, on(ask).sure], ['guide', true])
  assert.equal(on('what calls planStack?').to, 'guide')
  assert.equal(on('start on AC-200').to, 'desk') // other work, by name: still routed
})

test('the regression: an item is open and the words name other work: the front desk', () => {
  for (const answering of [false, true]) {
    const w = at('rebase PR 104 and fix the test', { open: pr('revise'), answering })
    assert.equal(w.to, 'desk', `answering ${answering}`)
    assert.equal(w.sure, true)
  }
  assert.equal(at('start on AC-200', { open: pr('revise') }).to, 'desk')
  assert.equal(at('can you rebase #105', { open: pr() }).to, 'desk')
  // the open item named is not other work; a remark that mentions another PR is not an order
  assert.equal(at('rebase PR 2224 and fix the test', { open: pr('revise') }).to, 'agent')
  assert.equal(at('PR 104 is the one that broke it', { open: pr('revise') }).to, 'agent')
  assert.equal(at('the same as in PR 104', { open: pr('revise'), answering: true }).to, 'answer')
})

test('a question or a guide is the guide’s, never the item’s agent', () => {
  for (const q of ['why did the check fail?', 'what needs me', 'warum ist das rot', 'wie geht das weiter?']) {
    assert.deepEqual(
      [at(q, { open: pr('revise') }).to, at(q, { open: pr('revise'), answering: true }).to, at(q).to],
      ['guide', 'guide', 'guide'],
      q,
    )
    // with an item open the rules are not sure it was not meant for the agent: Change offers it
    assert.equal(at(q, { open: pr('revise') }).sure, false, q)
    assert.deepEqual(at(q, { open: pr('revise') }).or, ['agent', 'desk'], q)
    assert.deepEqual(at(q, { open: pr('revise'), answering: true }).or, ['answer', 'desk'], q)
    assert.equal(at(q).sure, true, q)
  }
  for (const g of [
    'walk me through this PR',
    'Guide me through the diff please',
    'can you show me around',
    'show me how the checks work',
    'give me a tour',
    'führ mich durch die Änderungen',
    'zeig mir wie das geht',
    'erklär mir den Diff',
  ]) {
    assert.ok(guides(g), g)
    assert.deepEqual([at(g, { open: pr('revise'), answering: true }).to, at(g).to], ['guide', 'guide'], g)
    assert.equal(at(g, { open: pr('revise'), answering: true }).sure, true, g)
  }
  assert.ok(!guides('show me the board')) // (a place: the router's)
  assert.ok(!guides('guide the user through signup in the README'))
})

test('an instruction that fits the open item’s agent is its agent’s', () => {
  for (const t of ['fix the failing test', 'rename it to seatPause', 'ändere den Titel', 'entferne die Warnung'])
    assert.deepEqual([at(t, { open: pr('revise') }).to, at(t, { open: pr('revise') }).sure], ['agent', true], t)
  assert.equal(at('look at the retry path again', { open: pr('review') }).to, 'agent')
  assert.equal(at('fix the failing test', { open: pr() }).to, 'agent') // (nobody on it: the page starts one)
  assert.equal(at('thanks, that is what I meant', { open: pr('review') }).to, 'agent') // (plain words: whoever is there)
})

test('an instruction the open agent’s task does not fit goes to the front desk', () => {
  const w = at('implement the retry backoff', { open: pr('review') })
  assert.deepEqual([w.to, w.sure, w.or], ['desk', true, ['agent']])
  assert.equal(at('review it again', { open: pr('revise') }).to, 'desk')
  assert.equal(at('baue den Export', { open: pr('review') }).to, 'desk')
  assert.equal(
    at('implement the retry backoff', { open: { kind: 'ticket', ids: ['AC-200'], work: 'implement' } }).to,
    'agent',
  )
})

test('while answering: words that read as an answer are the answer', () => {
  for (const t of ['yes, do it', 'the second one', 'rebase it', 'use the old name', 'ja, mach das', 'no']) {
    const w = at(t, { open: pr('review'), answering: true })
    assert.deepEqual([w.to, w.sure], ['answer', true], t)
  }
  // (an agent that asked takes any answer: its task is not weighed against it)
  assert.equal(at('implement it the simple way', { open: pr('review'), answering: true }).to, 'answer')
})

test('nothing open: an instruction is routed, as it was', () => {
  assert.equal(at('rebase PR 104 and fix the test').to, 'desk')
  assert.equal(at('ship AC-200').to, 'desk')
  assert.equal(at('ship AC-200?').to, 'guide')
})

test('a page with a listener of its own (a plan, Design) keeps its words, but not a guide or named work', () => {
  const plan: Open = { kind: 'other', ids: [] }
  assert.equal(at('why three tickets?', { open: plan }).to, 'agent')
  assert.equal(at('split the second ticket', { open: plan }).to, 'agent')
  assert.equal(at('walk me through this plan', { open: plan }).to, 'guide')
  assert.equal(at('rebase PR 104', { open: plan }).to, 'desk')
})

test('an older server (no front desk): the open item’s agent, or the assistant where nothing is open', () => {
  assert.equal(at('rebase PR 104 and fix the test', { open: pr('revise'), desk: false }).to, 'agent')
  assert.equal(at('implement the retry backoff', { open: pr('review'), desk: false }).to, 'agent')
  assert.equal(at('rebase PR 104', { desk: false }).to, 'guide')
  assert.equal(at('why did the check fail?', { open: pr('revise'), desk: false }).to, 'agent')
  assert.deepEqual(at(GUIDE, { open: pr('review'), answering: true, desk: false }).or, ['answer'])
})

test('the parts: an order, and the names that are not the open item’s', () => {
  assert.ok(tells('rebase PR 104'))
  assert.ok(tells('can you shorten the intro'))
  assert.ok(!tells('rebase PR 104?'))
  assert.ok(!tells('the second one'))
  assert.deepEqual(othersIn('rebase #104 and AC-200, then PR 2224', names, pr()), ['acme/app#104', 'AC-200'])
  assert.deepEqual(othersIn('fix #104', names, { kind: 'ticket', ids: ['AC-200', 'acme/app#104'] }), [])
})
