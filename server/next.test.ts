import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardsIn, cardsOf, DECIDE_NOTE, expandResult, fromAgent, proseOf } from './next.ts'

const block = (json: string) => `Reviewed #12: two findings in crit.\n\n\`\`\`deck-next\n${json}\n\`\`\`\n`

test('the decisions block is split off the prose and read as data', () => {
  const { text, steps } = fromAgent(
    block(
      JSON.stringify({
        decisions: [
          {
            topic: 'Retry cap',
            question: 'Keep the cap at 3?',
            options: [{ label: 'Keep 3', reply: 'keep it', recommended: true }, { label: 'Raise' }],
          },
          {
            topic: 'Post as',
            question: 'Comments or approve?',
            why: 'decides what lands on GitHub',
            blocking: true,
            options: [{ label: 'Comments', reply: 'post as comments' }],
          },
        ],
        actions: [
          { label: 'Push & reply', reply: 'push', kind: 'publish' },
          { label: 'Odd', kind: 'launch' },
        ],
      }),
    ),
  )
  assert.equal(text, 'Reviewed #12: two findings in crit.')
  assert.equal(steps?.source, 'agent')
  assert.equal(steps?.costUsd, 0)
  // blocking first; a missing reply falls back to the label
  assert.deepEqual(
    steps?.decisions.map((d) => d.topic),
    ['Post as', 'Retry cap'],
  )
  assert.equal(steps?.decisions[0].why, 'decides what lands on GitHub')
  assert.deepEqual(steps?.decisions[1].options[1], { label: 'Raise', reply: 'Raise' })
  // an unknown kind is kept, as other
  assert.deepEqual(
    steps?.actions.map((a) => a.kind),
    ['publish', 'other'],
  )
})

test('nothing asked is an answer too: no small-model read afterwards', () => {
  const { steps } = fromAgent(block('{"decisions":[],"actions":[]}'))
  assert.deepEqual(steps, { steps: [], decisions: [], actions: [], costUsd: 0, source: 'agent' })
  assert.deepEqual(fromAgent(block('{"steps":[]}')).steps, {
    steps: [],
    decisions: [],
    actions: [],
    costUsd: 0,
    source: 'agent',
  })
})

test('no block, or one that does not parse: the prose is read the old way', () => {
  assert.equal(fromAgent('Done, nothing else.').steps, undefined)
  const bad = fromAgent(block('{"decisions": ['))
  assert.equal(bad.steps, undefined)
  assert.equal(bad.text, 'Reviewed #12: two findings in crit.') // the broken block still stays out of the summary
  // a block with words after it is read all the same, and those words are kept
  const after = fromAgent(`${block('{"directions":[]}')}\nOne more thing.`)
  assert.equal(after.steps?.source, 'agent')
  assert.equal(after.text, 'Reviewed #12: two findings in crit.\n\nOne more thing.')
})

test('decisions without a question or options are dropped', () => {
  const { steps } = fromAgent(
    block(
      '{"decisions":[{"topic":"x","question":"","options":[{"label":"a"}]},{"topic":"y","question":"q?","options":[]}],"actions":[]}',
    ),
  )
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
  const m =
    'Blocked on the push.\n\n```deck-next\n{"steps":[{"text":"Force-push the rebased branch","kind":"publish"}]}\n```\n\nhttps://github.com/o/r/pull/6001'
  assert.equal(proseOf(m), 'Blocked on the push.')
  assert.equal(fromAgent(m).steps?.steps.length, 1)
})

test('the block is the whole answer: its fields reach every reader, whatever the prose says', async () => {
  const { expandResult, fromAgent, proseOf } = await import('./next.ts')
  const { prStatesIn, handoversIn } = await import('./exec.ts')
  const { repliesIn } = await import('./replies.ts')
  const { watchesIn } = await import('./watch.ts')
  const { stackEndedEarly } = await import('./side.ts')
  const block = {
    state: 'done',
    why: 'all four worked',
    prs: [
      { n: 5, state: 'marked', sha: '9d2ffe4' },
      { n: 6, state: 'clean' },
      { n: 7, state: 'needs-you', note: 'keep the flag?' },
    ],
    replies: [{ pr: 5, comment: 11, body: 'fixed' }],
    watches: [{ check: 'true', then: 'go on' }],
    handovers: [{ to: 'ab-12', brief: 'do the\nother part' }],
    decided: ['keep 30 s'],
    directions: [{ title: 'Publish', steps: [{ act: 'publish', need: 'must', text: 'Push' }] }],
  }
  const msg = 'I worked the stack, in my own words.\n\n```deck-next\n' + JSON.stringify(block) + '\n```'
  const out = expandResult(msg, 'stack')
  assert.deepEqual(
    prStatesIn(out).map((x) => [x.n, x.state, x.sha ?? x.note]),
    [
      [5, 'marked', '9d2ffe4'],
      [6, 'clean', undefined],
      [7, 'yours', 'keep the flag?'],
    ],
  )
  assert.deepEqual(repliesIn(out), [{ pr: 5, comment: 11, body: 'fixed' }])
  assert.equal(watchesIn(out)[0].then, 'go on')
  assert.deepEqual(handoversIn(out, []), [{ id: 'AB-12', brief: 'do the\nother part' }])
  assert.match(out, /^DECISION: keep 30 s$/m)
  assert.equal(stackEndedEarly({ role: 'stack', state: 'done', summary: proseOf(out) }), false) // it said where it ends
  assert.equal(fromAgent(out).steps?.directions?.[0].title, 'Publish') // the block still ends the message
  assert.match(
    expandResult('x\n\n```deck-next\n{"state":"failed","why":"no access","directions":[]}\n```', 'side'),
    /^SIDE failed: no access$/m,
  )
  assert.equal(expandResult('no block'), 'no block')
  assert.equal(expandResult('x\n\n```deck-next\n{"directions":[]}\n```'), 'x\n\n```deck-next\n{"directions":[]}\n```') // nothing to add
})

test('the cards an agent wrote are read from its block: cut to their sizes, junk left out', () => {
  const long = 'x'.repeat(900)
  const c = cardsOf({
    cards: {
      understanding: {
        status: '3 behaviours change, tests cover 2',
        changed: 'The retry now stops at 3.',
        points: [
          {
            text: '  A result over 500 tokens is sent as\n several appends. ',
            example: 'a 600-token result is sent as two appends',
            file: 'server/send.ts',
            lines: '12-40',
          },
          { text: long, example: long, lines: '7' },
          { text: '' },
          'junk',
          { text: 'Third.', file: 'a.ts', lines: 'near the top' },
          ...Array.from({ length: 9 }, (_, i) => ({ text: `Point ${i}.` })),
        ],
        edges: ['It does not cover streaming.', 2, 'b', 'c', 'd'],
      },
      intent: {
        status: long,
        problem: 'AB-1 asked for results that fit one message.',
        chosen: { label: 'Split on append', why: 'no schema change' },
        setAside: [
          { label: 'A rewrite', why: 'too large' },
          { why: 'no label' },
          'junk',
          { label: 'b' },
          { label: 'c' },
          { label: 'd' },
          { label: 'e' },
        ],
        watch: ['Latency of the second append', '', 'b', 'c', 'd', 'e'],
        sources: ['ticket AB-1', 'the PR description', 3, 'c', 'd', 'e', 'f', 'g'],
      },
    },
  })
  const u = c.understanding!,
    i = c.intent!
  assert.equal(u.status, '3 behaviours change, tests cover 2')
  assert.equal(u.points.length, 8)
  assert.deepEqual(u.points[0], {
    text: 'A result over 500 tokens is sent as several appends.',
    example: 'a 600-token result is sent as two appends',
    file: 'server/send.ts',
    lines: '12-40',
  })
  assert.equal(u.points[1].text.length, 400)
  assert.equal(u.points[1].example!.length, 300)
  assert.equal(u.points[1].lines, undefined) // lines say nothing without their file
  assert.deepEqual(u.points[2], { text: 'Third.', file: 'a.ts' }) // lines that aren't a range are dropped
  assert.deepEqual(u.edges, ['It does not cover streaming.', 'b', 'c'])
  assert.equal(u.changed, 'The retry now stops at 3.')
  assert.equal(i.status.length, 60)
  assert.deepEqual(
    i.setAside.map((x) => x.label),
    ['A rewrite', 'b', 'c', 'd'],
  )
  assert.equal(i.watch.length, 4)
  assert.equal(i.sources.length, 6)
})

test('a card with nothing to say is no card, and one bad card never costs the other', () => {
  assert.deepEqual(cardsOf({}), {})
  assert.deepEqual(cardsOf({ cards: 'yes' }), {})
  assert.deepEqual(
    cardsOf({ cards: { understanding: { status: 'Fine', points: [] }, intent: { status: 'Fine' } } }),
    {},
  )
  const c = cardsOf({ cards: { understanding: { points: [{ text: 'One.' }] }, intent: { problem: 'It broke.' } } })
  assert.equal(c.understanding!.status, '1 point') // no status given: the count, a fact
  assert.deepEqual(c.intent, {
    status: 'No approach named',
    problem: 'It broke.',
    chosen: { label: '', why: '' },
    setAside: [],
    watch: [],
    sources: [],
  })
})

test('a message says whether its block spoke of the cards', () => {
  assert.equal(cardsIn('No block here.'), undefined)
  assert.deepEqual(cardsIn(block('{"directions":[]}')), {}) // left out: they still hold
  assert.equal(
    cardsIn(block('{"directions":[],"cards":{"intent":{"problem":"It broke."}}}'))!.intent!.problem,
    'It broke.',
  )
  assert.equal(cardsIn(block('not json')), undefined)
})

test('the block with cards still reads as the next moves, and the prose hides it', () => {
  const msg = block('{"directions":[],"state":"done","cards":{"intent":{"problem":"It broke."}}}')
  assert.equal(fromAgent(msg).steps?.source, 'agent')
  assert.equal(proseOf(msg), 'Reviewed #12: two findings in crit.')
  assert.equal(expandResult(msg), msg) // nothing of the cards is written out as a line
})

test('a handover to "new" in the block becomes a direction on the card, not a line nobody reads', async () => {
  const { expandResult } = (await import('./next.ts')) as any
  const out = expandResult(
    'Done.\n\n```deck-next\n{"directions":[],"state":"done","handovers":[{"to":"new","brief":"Build the toggle\\non top of the stack"}]}\n```',
    'stack',
  )
  assert.doesNotMatch(out, /HANDOVER NEW/)
  assert.match(out, /"act":"handover","need":"must","to":"new","text":"Build the toggle"/)
  assert.match(out, /STACK done/)
})

test('a point may carry the proof of a check that ran: kept whole and cut to size, else none', () => {
  const point = (proof: unknown) => ({ text: 'The retry stops at 3.', proof })
  const c = cardsOf({
    cards: {
      understanding: {
        points: [
          point({ run: 'node --test server/retry.test.ts', result: 'pass', evidence: 'ok 4 - stops after 3 tries' }),
          point({ run: `npm test ${'x'.repeat(300)}`, result: 'fail', evidence: 'e'.repeat(400) }),
          point({ run: 'npm test', result: 'maybe' }),
          point({ result: 'pass' }),
          point('it passed'),
          point({ run: 'npm test', result: 'pass' }),
        ],
      },
    },
  })
  const ps = c.understanding!.points
  assert.deepEqual(ps[0].proof, {
    run: 'node --test server/retry.test.ts',
    result: 'pass',
    evidence: 'ok 4 - stops after 3 tries',
  })
  assert.equal(ps[1].proof?.result, 'fail')
  assert.equal(ps[1].proof?.run.length, 200)
  assert.equal(ps[1].proof?.evidence?.length, 240)
  for (const p of ps.slice(2, 5)) assert.equal('proof' in p, false) // no result, no run, not an object: no proof
  assert.deepEqual(ps[5].proof, { run: 'npm test', result: 'pass' })
  // the prompt asks for it, and for no invented one
  assert.match(DECIDE_NOTE, /"proof":\{"run":/)
  assert.match(DECIDE_NOTE, /never invent one/)
})
