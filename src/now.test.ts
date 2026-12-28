import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Now, Offered } from '../server/contract.ts'
import type { Go } from '../server/moves.ts'
import { asksOf, cardMode, elapsed, goLive, listed, shortNow, type NextView } from './now.ts'
import { nowOf } from '../server/now.ts'
import { saidIn, waiting, withMine, type Mine } from './mine.ts'

const d = (title: string, by: 'agent' | 'concierge' = 'agent'): Offered => ({
  title,
  by,
  steps: [{ act: 'agent', need: 'must', text: `do ${title}`, id: title }],
})
const offer = (ds: Offered[]): NextView['steps'] => ({
  steps: [],
  decisions: [],
  actions: [],
  for: 'x',
  costUsd: 0,
  directions: ds,
})
const now = (who: Now['who'], state: Now['state'], line = 'x'): Now => ({ who, state, line, tone: 'idle' })
const go = (states: Go['steps'][number]['state'][], dir = 'A'): Go => ({
  id: 'g',
  dir,
  at: '2026-01-01T00:00:00Z',
  results: [],
  steps: states.map((state, i) => ({ i, act: 'job', text: `step ${i}`, state })),
})

test('the Next card is in one state at a time, and a go under way comes before everything else', () => {
  assert.equal(cardMode(undefined), 'loading')
  assert.equal(cardMode(undefined, { starting: true }), 'going') // the click, before any answer
  assert.equal(cardMode({ pending: true, ask: '/prs/o%2Fr%2312/next', steps: null }), 'unread')
  assert.equal(cardMode({ steps: offer([d('A')]), go: go(['running']), now: now('agent', 'working') }), 'going')
  assert.equal(
    cardMode({
      steps: offer([d('A')]),
      replan: { state: 'running', why: 'new comments' },
      now: now('agent', 'working'),
    }),
    'replanning',
  )
  assert.equal(cardMode({ steps: offer([d('A')]), now: now('agent', 'working') }), 'working')
  assert.equal(cardMode({ steps: offer([d('A')]), now: now('agent', 'queued') }), 'working')
  assert.equal(cardMode({ steps: offer([d('A')]), now: now('concierge', 'running') }), 'working')
  assert.equal(
    cardMode({ steps: offer([d('A')]), replan: { state: 'due', why: 'ci went red' }, now: now('you', 'ready') }),
    'offered',
  )
  assert.equal(cardMode({ steps: offer([d('A')]), go: go(['done', 'failed']), now: now('you', 'ready') }), 'offered') // an ended go: its states sit on the offer's rows
  assert.equal(cardMode({ steps: null, now: now('nobody', 'done') }), 'empty')
  assert.equal(
    cardMode({ steps: offer([]), gone: [{ dir: 'A', act: 'watch', text: 'watch CI', why: 'CI already passed' }] }),
    'empty',
  )
})
test("with no `now` in the answer the page's own busy decides whether the offer is folded", () => {
  assert.equal(cardMode({ steps: offer([d('A')]) }, { busy: true }), 'working')
  assert.equal(cardMode({ steps: offer([d('A')]) }), 'offered')
  assert.equal(cardMode({ steps: offer([d('A')]), now: now('you', 'ready') }, { busy: true }), 'offered') // `now` is the one word
})
test('a go whose direction the offer dropped keeps its rows while it runs or holds a failure', () => {
  assert.deepEqual(
    listed({ steps: offer([d('B')]), go: go(['running']) }).map((x) => x.title),
    ['A', 'B'],
  )
  assert.deepEqual(
    listed({ steps: offer([d('B')]), go: go(['done', 'failed']) }).map((x) => x.title),
    ['A', 'B'],
  )
  assert.deepEqual(
    listed({ steps: offer([d('B')]), go: go(['done']) }).map((x) => x.title),
    ['B'],
  )
  assert.deepEqual(
    listed({ steps: offer([d('A'), d('B')]), go: go(['running']) }).map((x) => x.title),
    ['A', 'B'],
  )
  assert.equal(goLive(go(['sent', 'done'])), false)
  assert.equal(goLive(go(['held'])), true)
})
test('the header pill says the Now line in the words of the table', () => {
  assert.equal(shortNow(now('agent', 'working')), 'Working')
  assert.equal(shortNow(now('concierge', 'running')), 'Working')
  assert.equal(shortNow(now('you', 'asks')), 'Asks you')
  assert.equal(shortNow(now('you', 'ready')), 'Ready for you')
  assert.equal(shortNow(now('reviewers', 'waiting')), 'With reviewers')
  assert.equal(shortNow(now('agent', 'replanning')), 'Re-planning')
  assert.equal(shortNow(now('concierge', 'failed')), 'Failed')
  assert.equal(shortNow(now('nobody', 'done', 'Merged yesterday')), 'Merged')
  assert.equal(shortNow(now('nobody', 'done', 'It was closed')), 'Closed')
  assert.equal(shortNow(now('nobody', 'done', 'All clear')), 'All clear')
  assert.equal(shortNow(now('nobody', 'done', '')), undefined) // nothing said: the pill keeps its own word
  assert.equal(shortNow(undefined), undefined)
})
// the lines themselves are the server's (server/now.ts): read from it, so a line it words anew is caught here
test('what Concierge has at hand for the agent reads as a wait, its own tools as work, a cut run as interrupted', () => {
  const said = (i: object) => shortNow(nowOf({ facts: { prs: [] } as never, offered: 0, ...i }))
  const step = (act: string) => ({ go: { at: '', steps: [{ act, text: 'x', state: 'running' }] } })
  assert.equal(said(step('job')), 'Waiting for a job')
  assert.equal(said(step('watch')), 'Waiting for a check')
  assert.equal(said(step('side')), 'Waiting for a side quest')
  assert.equal(said({ waits: { what: '"pnpm eval"' } }), 'Waiting for a job')
  assert.equal(said({ op: { label: 'Smart publish', state: 'running' } }), 'Working')
  assert.equal(said({ run: { state: 'interrupted' } }), 'Interrupted')
  assert.equal(said({ run: { state: 'failed', error: 'the tests' } }), 'Failed')
  const publishing = nowOf({ facts: { prs: [] } as never, offered: 0, op: { label: 'Publish', state: 'running' } })
  assert.equal(shortNow(publishing, { state: 'publishing' }), 'Publishing')
})
test('elapsed time reads in seconds, minutes, then hours', () => {
  const t = Date.parse('2026-01-01T00:00:00Z')
  assert.equal(elapsed('2026-01-01T00:00:00Z', t + 12_000), '12s')
  assert.equal(elapsed('2026-01-01T00:00:00Z', t + 4 * 60_000 + 5000), '4m')
  assert.equal(elapsed('2026-01-01T00:00:00Z', t + 65 * 60_000), '1h 05m')
  assert.equal(elapsed('2026-01-01T00:00:00Z', t - 5000), '0s') // a clock behind the server's never counts backwards
  assert.equal(elapsed(undefined, t), '')
})

const mine = (text: string, had = 0, id = 1): Mine => ({ id, text, at: '2026-01-01T00:00:05Z', had })
const you = (text: string, at = '2026-01-01T00:00:00Z') => ({ kind: 'you', text, at })
test("a turn of yours shows at the end of the feed until the server's entry with its words arrives", () => {
  const feed = [you('hello'), { kind: 'result', text: 'hi', at: '2026-01-01T00:00:09Z' }]
  const out = withMine(feed, [mine('rebase it')])
  assert.equal(out.length, 3)
  assert.deepEqual(out.at(-1), { kind: 'you', text: 'rebase it', at: '2026-01-01T00:00:09Z' }) // never before the line it follows
  assert.equal(withMine([...feed, you('rebase it')], [mine('rebase it')]).length, 3) // arrived: only the real one
  assert.equal(withMine(feed, []), feed)
})
test("the same words said before don't count as this turn having arrived", () => {
  const feed = [you('ok'), you('ok')]
  assert.equal(saidIn(feed, 'ok'), 2)
  assert.equal(waiting(feed, [mine('ok', 2)]).length, 1) // said twice before: this third one is still on its way
  assert.equal(waiting([...feed, you('ok')], [mine('ok', 2)]).length, 0)
  assert.equal(saidIn([you('I chose: A.\n\nand  mind the\nflag')], 'and mind the flag'), 1) // sent on with more around it, spacing aside
  assert.equal(saidIn([{ kind: 'result', text: 'ok', at: '' }], 'ok'), 0)
})

test('what the offer asks of you: its decide steps, each question once', () => {
  const ask = (text: string, id: string) => ({
    act: 'decide' as const,
    need: 'must' as const,
    text,
    options: [{ label: 'Yes' }],
    id,
  })
  assert.deepEqual(asksOf(undefined), [])
  assert.deepEqual(asksOf({ steps: null }), [])
  assert.deepEqual(
    asksOf({
      steps: offer([
        { ...d('A'), steps: [...d('A').steps, ask('Keep the cap at 3?', 'q1')] },
        { ...d('B'), steps: [ask('Keep the cap at 3?', 'q2'), ask('Post as comments?', 'q3')] },
      ]),
    }),
    ['Keep the cap at 3?', 'Post as comments?'],
  )
})
