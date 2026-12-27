// The closing block as agents really write it: found wherever it stands, small slips read through, one wrong field
// costing only itself, and everything left out said.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closingBlock } from './closingBlock.ts'
import { prStatesIn } from './exec.ts'
import { expandResult, faultsOf, fromAgent, proseOf } from './next.ts'
import { notesIn } from './notes.ts'
import { repliesIn } from './replies.ts'
import { threadsIn } from './threads.ts'
import { watchesIn } from './watch.ts'

const FULL = {
  state: 'done',
  prs: [{ n: 5, state: 'marked', sha: '9d2ffe4' }],
  replies: [{ pr: 5, comment: 11, body: 'fixed, thanks' }],
  watches: [{ run: 'pnpm test', then: 'read it' }],
  threads: [{ id: 7, state: 'fixed' }],
  notes: [{ box: 'solution/1', text: 'untested on Windows' }],
  directions: [{ title: 'Publish', steps: [{ act: 'publish', need: 'must', text: 'Push' }] }],
}
const said = (json: string, tag = 'deck-next', after = '') => `I worked #5.\n\n\`\`\`${tag}\n${json}\n\`\`\`${after}`
/** What every reader of the block takes from an answer. */
const taken = (message: string) => {
  const out = expandResult(message, 'stack')
  return {
    prs: prStatesIn(out).map((x) => `${x.n} ${x.state} ${x.sha}`),
    done: /^STACK done$/m.test(out),
    replies: repliesIn(out).map((x) => x.body),
    jobs: watchesIn(out).map((x) => x.run),
    threads: threadsIn(out).map((x) => `${x.id} ${x.state}`),
    notes: notesIn(out).map((x) => x.text),
    directions: fromAgent(out).steps?.directions?.map((d) => d.title),
  }
}
const ALL = {
  prs: ['5 marked 9d2ffe4'],
  done: true,
  replies: ['fixed, thanks'],
  jobs: ['pnpm test'],
  threads: ['7 fixed'],
  notes: ['untested on Windows'],
  directions: ['Publish'],
}
const json = JSON.stringify(FULL)

test('every reader takes the whole block, with words after it, a language on its fence or a comma too many', () => {
  const pretty = JSON.stringify(FULL, null, 1)
  for (const [what, message] of Object.entries({
    'as asked': said(json),
    'a sentence after it': said(json, 'deck-next', '\n\nTell me if you want it another way.'),
    'another code block after it': said(json, 'deck-next', '\n\nI ran:\n```sh\npnpm test\n```'),
    'a language before the tag': said(json, 'json deck-next'),
    'a language after the tag': said(json, 'deck-next json'),
    'trailing commas': said(pretty.replace(/\n(\s*[}\]])/g, ',\n$1')),
    'Windows line ends': said(pretty).replaceAll('\n', '\r\n'),
  })) {
    assert.deepEqual(taken(message), ALL, what)
    assert.deepEqual(faultsOf(message), { dropped: [] }, what)
    assert.ok(!proseOf(message).includes('deck-next'), what)
  }
})

test('the last block is the one read, and words that only name it are not a block', () => {
  assert.equal(closingBlock(`${said('{"state":"failed"}')}\n\n${said('{"state":"done"}')}`)?.fields?.state, 'done')
  assert.equal(closingBlock('I end with a ```deck-next block, as asked.\nThat is all.'), undefined)
})

test('a comma inside a string is the writer’s, and nothing but a trailing comma is repaired', () => {
  assert.equal(closingBlock(said('{"why":"one ,] two ,}",}'))?.fields?.why, 'one ,] two ,}')
  for (const [bad, why] of [
    ['{"state":"done" // finished\n}', /does not parse/],
    ["{'state':'done'}", /does not parse/],
    ['{"directions":[', /does not parse/],
    ['["done"]', /no JSON object/],
  ] as const) {
    assert.match(faultsOf(said(bad)).unread!, why)
    assert.equal(expandResult(said(bad)), said(bad))
    assert.equal(fromAgent(said(bad)).steps, undefined)
  }
  assert.match(faultsOf('Done.\n```deck-next\n{"state":"done"}').unread!, /fence is missing/)
  assert.match(faultsOf('Done, all pushed.').unread!, /no deck-next block/)
})

test('one wrong field costs only itself, and each thing left out is said with why', () => {
  const message = said(
    JSON.stringify({
      ...FULL,
      state: 'finished',
      prs: [
        ...FULL.prs,
        { n: 6, state: 'fixed' },
        { state: 'clean' },
        { n: 8, state: 'needs you', note: 'keep it?', sha: 4 },
      ],
      replies: [...FULL.replies, { pr: 5, comment: 'the second one', body: 'meant for a thread' }, { pr: 5 }],
      watches: { run: 'pnpm lint', then: 'x' },
      directions: [...FULL.directions, { title: 'Prove it', steps: [{ act: 'job', text: 'Eval' }] }],
      reply: 'a misspelt field',
    }),
  )
  assert.deepEqual(taken(message), {
    ...ALL,
    prs: ['5 marked 9d2ffe4', '8 yours undefined'],
    done: false,
    jobs: [],
  })
  const { unread, dropped } = faultsOf(message)
  assert.equal(unread, undefined)
  for (const part of [
    /^state: .*"finished"/,
    /^prs\[1\]: state: .*"fixed"/,
    /^prs\[2\]: it names no pull request/,
    /^prs\[3\]\.sha: /,
    /^replies\[1\]: comment: /,
    /^replies\[2\]: it has no body/,
    /^watches: .*Array/,
    /^reply: not a field/,
    /"Eval": a job step needs a command/,
    /"Prove it": a direction with no step/,
  ])
    assert.ok(
      dropped.some((d) => part.test(d)),
      `${part} in ${JSON.stringify(dropped, null, 1)}`,
    )
  assert.equal(dropped.length, 10)
})

test('directions that were offered and all fell are not the agent’s word that nothing is left', () => {
  assert.equal(fromAgent(said('{"directions":{"title":"x"}}')).steps, undefined)
  assert.equal(fromAgent(said('{"directions":[{"title":"x","steps":[]}]}')).steps, undefined)
  assert.deepEqual(fromAgent(said('{"directions":[]}')).steps?.steps, [])
})
