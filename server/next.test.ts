import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromAgent, proseOf } from './next.ts'

const block = (json: string) => `Reviewed #12: two findings in crit.\n\n\`\`\`deck-next\n${json}\n\`\`\`\n`

test('the decisions block is split off the prose and read as data', () => {
  const { text, steps } = fromAgent(block(JSON.stringify({
    decisions: [
      { topic: 'Retry cap', question: 'Keep the cap at 3?', options: [{ label: 'Keep 3', reply: 'keep it', recommended: true }, { label: 'Raise' }] },
      { topic: 'Post as', question: 'Comments or approve?', why: 'decides what lands on GitHub', blocking: true, options: [{ label: 'Comments', reply: 'post as comments' }] },
    ],
    actions: [{ label: 'Push & reply', reply: 'push', kind: 'publish' }, { label: 'Odd', kind: 'launch' }],
  })))
  assert.equal(text, 'Reviewed #12: two findings in crit.')
  assert.equal(steps?.source, 'agent')
  assert.equal(steps?.costUsd, 0)
  // blocking first; a missing reply falls back to the label
  assert.deepEqual(steps?.decisions.map((d) => d.topic), ['Post as', 'Retry cap'])
  assert.equal(steps?.decisions[0].why, 'decides what lands on GitHub')
  assert.deepEqual(steps?.decisions[1].options[1], { label: 'Raise', reply: 'Raise' })
  // an unknown kind is kept, as other
  assert.deepEqual(steps?.actions.map((a) => a.kind), ['publish', 'other'])
})

test('nothing asked is an answer too: no small-model read afterwards', () => {
  const { steps } = fromAgent(block('{"decisions":[],"actions":[]}'))
  assert.deepEqual(steps, { steps: [], decisions: [], actions: [], costUsd: 0, source: 'agent' })
  assert.deepEqual(fromAgent(block('{"steps":[]}')).steps, { steps: [], decisions: [], actions: [], costUsd: 0, source: 'agent' })
})

test('no block, or one that does not parse: the prose is read the old way', () => {
  assert.equal(fromAgent('Done, nothing else.').steps, undefined)
  const bad = fromAgent(block('{"decisions": ['))
  assert.equal(bad.steps, undefined)
  assert.equal(bad.text, 'Reviewed #12: two findings in crit.') // the broken block still stays out of the summary
  // a block that is not at the end is part of the message, not its hand-back
  assert.equal(fromAgent(`${block('{}')}\nOne more thing.`).steps, undefined)
})

test('decisions without a question or options are dropped', () => {
  const { steps } = fromAgent(block('{"decisions":[{"topic":"x","question":"","options":[{"label":"a"}]},{"topic":"y","question":"q?","options":[]}],"actions":[]}'))
  assert.deepEqual(steps?.decisions, [])
})

test('the feed shows the prose only', () => {
  assert.equal(proseOf(block('{"decisions":[],"actions":[]}')), 'Reviewed #12: two findings in crit.')
  assert.equal(proseOf('plain'), 'plain')
})

test('a step that only watches CI is not one for you', async () => {
  const { watchesCi } = await import('./reply.ts')
  assert.equal(watchesCi("Read #5456's CI once it finishes and fix anything red"), true)
  assert.equal(watchesCi('Move DA-1292 to In Review once CI is green'), false)
  assert.equal(watchesCi('Force-push the rebased branch'), false)
})

test('a link after the block still ends the message: the block never shows raw (#6001)', () => {
  const m = 'Blocked on the push.\n\n```deck-next\n{"steps":[{"text":"Force-push the rebased branch","kind":"publish"}]}\n```\n\nhttps://github.com/o/r/pull/6001'
  assert.equal(proseOf(m), 'Blocked on the push.')
  assert.equal(fromAgent(m).steps?.steps.length, 1)
})

test('the block is the whole answer: its fields reach every reader, whatever the prose says', async () => {
  const { expandResult, fromAgent, proseOf } = await import('./next.ts')
  const { prStatesIn, handoversIn } = await import('./exec.ts')
  const { repliesIn } = await import('./replies.ts')
  const { watchesIn } = await import('./watch.ts')
  const { stackEndedEarly } = await import('./side.ts')
  const block = { state: 'done', why: 'all four worked', prs: [{ n: 5, state: 'marked', sha: '9d2ffe4' }, { n: 6, state: 'clean' }, { n: 7, state: 'needs-you', note: 'keep the flag?' }],
    replies: [{ pr: 5, comment: 11, body: 'fixed' }], watches: [{ check: 'true', then: 'go on' }], handovers: [{ to: 'ab-12', brief: 'do the\nother part' }], decided: ['keep 30 s'],
    directions: [{ title: 'Publish', steps: [{ act: 'publish', need: 'must', text: 'Push' }] }] }
  const msg = 'I worked the stack, in my own words.\n\n```deck-next\n' + JSON.stringify(block) + '\n```'
  const out = expandResult(msg, 'stack')
  assert.deepEqual(prStatesIn(out).map((x) => [x.n, x.state, x.sha ?? x.note]), [[5, 'marked', '9d2ffe4'], [6, 'clean', undefined], [7, 'yours', 'keep the flag?']])
  assert.deepEqual(repliesIn(out), [{ pr: 5, comment: 11, body: 'fixed' }])
  assert.equal(watchesIn(out)[0].then, 'go on')
  assert.deepEqual(handoversIn(out, []), [{ id: 'AB-12', brief: 'do the\nother part' }])
  assert.match(out, /^DECISION: keep 30 s$/m)
  assert.equal(stackEndedEarly({ role: 'stack', state: 'done', summary: proseOf(out) }), false) // it said where it ends
  assert.equal(fromAgent(out).steps?.directions?.[0].title, 'Publish') // the block still ends the message
  assert.match(expandResult('x\n\n```deck-next\n{"state":"failed","why":"no access","directions":[]}\n```', 'side'), /^SIDE failed: no access$/m)
  assert.equal(expandResult('no block'), 'no block')
  assert.equal(expandResult('x\n\n```deck-next\n{"directions":[]}\n```'), 'x\n\n```deck-next\n{"directions":[]}\n```') // nothing to add
})
