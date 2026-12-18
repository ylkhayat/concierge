// The assistant's pure parts: the stream's lines, when words go to it, an answer's intents as validated chips, the card's
// life (stream, stop, close, history, a page change), and the cost line. No network, no screen.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  askOf,
  chipsOf,
  costLine,
  createAssistant,
  historyOf,
  lines,
  offerCall,
  planAsk,
  type AskReq,
  type Card,
  type Intent,
  type Reply,
  goAction,
  tokensOf,
  type Sender,
} from './assistant.ts'
import { answer as serverAnswer, type Deps as ServerDeps } from '../../../server/assistant.ts'
import { emptySource } from '../../../server/assistantSnapshot.ts'
import { escAction } from './focus.ts'
import type { NavCtx } from './nav.ts'

const noop = () => {}
const nav = (over: Partial<NavCtx['shell']> = {}, page = true): NavCtx => ({
  page: page
    ? {
        panes: [
          { id: 'activity', label: 'Activity' },
          { id: 'board', label: 'Board' },
        ],
        mode: 'activity',
        go: noop,
      }
    : undefined,
  shell: {
    dest: 'inbox',
    prs: [
      { id: 'acme/web#104', title: 'Fix the cart' },
      { id: 'acme/web#9', title: 'Docs' },
    ],
    tickets: [{ id: 'AC-200', title: 'Billing' }],
    dests: [
      { id: 'work', label: 'Work' },
      { id: 'inbox', label: 'Inbox' },
    ],
    settings: [{ id: 'limits', label: 'Limits' }],
    hasList: false,
    goPr: noop,
    goTicket: noop,
    goDest: noop,
    openSettings: noop,
    toList: noop,
    here: () => noop,
    ...over,
  },
  find: (q) => (q === 'budget' ? [{ page: 'limits', say: 'Daily budget' }] : []),
})
const good: Reply = {
  ok: true,
  answer: 'Two things wait on you.',
  intents: [],
  cost: { usd: 0.0042, provider: 'claude', model: 'haiku', tokens: { input: 600, output: 212 } },
  dropped: 0,
}

// ── the stream ───────────────────────────────────────────────────────────────────────────────────────────────────────
test('stream lines: whole lines come out, a cut line waits for its end, rubbish is skipped', () => {
  const a = lines('', '{"partial":"Two"}\n{"partial":"Two thi')
  assert.deepEqual(a.events, [{ partial: 'Two' }])
  assert.equal(a.rest, '{"partial":"Two thi')
  const b = lines(a.rest, `ngs"}\nnot json\n{"nothing":1}\n\n{"done":${JSON.stringify(good)}}\n`)
  assert.deepEqual(b.events, [{ partial: 'Two things' }, { done: good }])
  assert.equal(b.rest, '')
  assert.deepEqual(lines('', '{"partial":3}\n{"done":null}\n').events, [])
})

// ── who gets the words ───────────────────────────────────────────────────────────────────────────────────────────────
test('? and /ask are explicit', () => {
  assert.equal(askOf('? why is this red'), 'why is this red')
  assert.equal(askOf('?why'), 'why')
  assert.equal(askOf('/ask what needs me'), 'what needs me')
  assert.equal(askOf('/ASK x'), 'x')
  assert.equal(askOf('/asking'), undefined)
  assert.equal(askOf('why?'), undefined)
  assert.equal(askOf('/pr 104'), undefined)
  assert.equal(askOf('?'), '')
})
test('routing: an agent keeps its words, the assistant takes them where no agent is, ? always asks', () => {
  const none = { agent: false, answering: false }
  const agent = { agent: true, answering: false }
  assert.deepEqual(planAsk('what needs me', none), { kind: 'ask', text: 'what needs me' })
  assert.deepEqual(planAsk('what needs me', agent), { kind: 'not' })
  assert.deepEqual(planAsk('? why is this red', agent), { kind: 'ask', text: 'why is this red' })
  assert.deepEqual(planAsk('/ask why', agent), { kind: 'ask', text: 'why' })
  assert.deepEqual(planAsk('?', agent), { kind: 'empty' })
  // the answer to the agent's question is the agent's; an unknown slash command is not a question
  assert.deepEqual(planAsk('yes, do it', { agent: false, answering: true }), { kind: 'not' })
  assert.deepEqual(planAsk('/nonsense', none), { kind: 'not' })
  assert.deepEqual(planAsk('   ', none), { kind: 'not' })
})

// ── intents as chips ─────────────────────────────────────────────────────────────────────────────────────────────────
test('chips: each intent is checked again against the page, and carries a dock action, never a path', () => {
  const intents: Intent[] = [
    { kind: 'open-pr', id: 'acme/web#104' },
    { kind: 'open-ticket', id: 'AC-200' },
    { kind: 'open-pane', pane: 'board' },
    { kind: 'open-settings', search: 'budget' },
    { kind: 'filter-work', list: 'pr', query: 'cart' },
    { kind: 'offer', action: 'fix-ci', id: 'acme/web#104' },
  ]
  const c = chipsOf(intents, nav())
  assert.deepEqual(
    c.map((x) => [x.kind, x.label]),
    [
      ['go', 'PR 104 · Fix the cart'],
      ['go', 'AC-200 · Billing'],
      ['go', 'Board'],
      ['go', 'Settings: Limits'],
      ['go', 'PRs: cart'],
      ['offer', 'Fix CI'],
    ],
  )
  assert.deepEqual(c[0].kind === 'go' && c[0].action, { kind: 'pr', id: 'acme/web#104' })
  assert.deepEqual(c[3].kind === 'go' && c[3].action, { kind: 'settings', page: 'limits' })
  assert.deepEqual(c[4].kind === 'go' && c[4].action, { kind: 'dest', id: 'work' })
  assert.ok(!JSON.stringify(c).includes('/prs'))
})
test('chips: what is not here is dropped (a stranger id, no such pane or page, the place you are at)', () => {
  const intents: Intent[] = [
    { kind: 'open-pr', id: 'evil/repo#1' },
    { kind: 'open-ticket', id: 'XX-1' },
    { kind: 'open-pane', pane: 'domain' },
    { kind: 'open-pane', pane: 'activity' }, // (the one shown)
    { kind: 'open-settings', page: 'secrets' },
    { kind: 'offer', action: 'fix-ci', id: 'evil/repo#1' },
    { kind: 'offer', action: 'merge' as never, id: 'acme/web#104' },
  ]
  assert.deepEqual(chipsOf(intents, nav()), [])
  // no page of its own (Inbox): a pane chip has nothing to go to; the open PR is not offered as a place
  assert.deepEqual(chipsOf([{ kind: 'open-pane', pane: 'board' }], nav({}, false)), [])
  assert.deepEqual(chipsOf([{ kind: 'open-pr', id: 'acme/web#9' }], nav({ openPr: 'acme/web#9' })), [])
  // the list's own page: nothing to filter toward
  assert.deepEqual(chipsOf([{ kind: 'filter-work', list: 'pr', query: 'x' }], nav({ dest: 'work' })), [])
  // plain Settings, no page named
  assert.equal(chipsOf([{ kind: 'open-settings' }], nav())[0].label, 'Settings')
})
test('an offer calls the existing action route of the pull request, for that one', () => {
  assert.deepEqual(offerCall('acme/web#104', 'rerun-ci'), {
    path: '/prs/acme%2Fweb%23104/actions',
    body: { action: 'rerun-ci', scope: 'this' },
  })
})

// ── the card ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const req = (text: string): AskReq => ({ text, page: { view: 'inbox' } })
const later = () => new Promise((r) => setTimeout(r, 5))
test('a card streams, then is done with its intents and cost; history is the last three of this page', async () => {
  const seen: AskReq[] = []
  const send: Sender = async (r, _s, partial) => {
    seen.push(r)
    partial('Two')
    partial('Two things')
    return { ...good, intents: [{ kind: 'open-pr', id: 'acme/web#104' }] }
  }
  const a = createAssistant(send)
  const states: string[] = []
  a.subscribe(() => states.push(`${a.get()?.state}:${a.get()?.text}`))
  await a.ask('app:inbox', req('q1'))
  assert.deepEqual(states, ['thinking:', 'streaming:Two', 'streaming:Two things', 'done:Two things wait on you.'])
  assert.equal(a.get()?.cost?.usd, 0.0042)
  assert.equal(seen[0].history, undefined)
  for (const q of ['q2', 'q3', 'q4', 'q5']) await a.ask('app:inbox', req(q))
  assert.deepEqual(
    seen[4].history?.map((h) => h.q),
    ['q2', 'q3', 'q4'],
  )
  // another page starts clean
  assert.deepEqual(historyOf(a.get(), 'app:agents'), [])
})
test('unavailable is a quiet line, not an error; a failed call is a line too', async () => {
  const a = createAssistant(async () => ({
    ok: false,
    unavailable: true,
    why: 'signin',
    message: 'No account is signed in.',
  }))
  await a.ask('k', req('x'))
  assert.equal(a.get()?.state, 'unavailable')
  assert.equal(a.get()?.message, 'No account is signed in.')
  const b = createAssistant(async () => {
    throw new Error('The assistant answered 500')
  })
  await b.ask('k', req('x'))
  assert.equal(b.get()?.state, 'failed')
})
test('stop keeps what was written and ignores the late answer; close removes the card', async () => {
  let release: (r: Reply) => void = noop
  let partial: (s: string) => void = noop
  const a = createAssistant(
    (_r, signal, p) =>
      new Promise((res, rej) => {
        partial = p
        release = res
        signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
      }),
  )
  const p = a.ask('k', req('x'))
  partial('Half an ans')
  assert.equal(a.get()?.state, 'streaming')
  assert.equal(a.stop(), true)
  await p
  assert.equal(a.get()?.state, 'stopped')
  assert.equal(a.get()?.text, 'Half an ans')
  release(good) // (a late answer changes nothing)
  await later()
  assert.equal(a.get()?.state, 'stopped')
  assert.equal(a.stop(), false)
  assert.equal(a.close(), true)
  assert.equal(a.get(), undefined)
  assert.equal(a.close(), false)
})
test('a new question stops the one under way; a page change drops the card, a tab change on the page does not', async () => {
  const gate: ((r: Reply) => void)[] = []
  const a = createAssistant(
    (_r, signal) => new Promise((res) => (gate.push(res), signal.addEventListener('abort', () => {}))),
  )
  void a.ask('pr:1', req('first'))
  void a.ask('pr:1', req('second'))
  gate[0](good) // the older one answers late
  gate[1]({ ...good, answer: 'second answer' })
  await later()
  assert.equal(a.get()?.q, 'second')
  assert.equal(a.get()?.text, 'second answer')
  a.forget('pr:1') // (a tab of the same page)
  assert.ok(a.get())
  a.forget('pr:2')
  assert.equal(a.get(), undefined)
})
test('history carries only finished answers', () => {
  const c = { key: 'k', q: 'now', state: 'stopped', text: 'half', intents: [], turns: [{ q: 'a', a: 'b' }] } as Card
  assert.deepEqual(historyOf(c, 'k'), [{ q: 'a', a: 'b' }])
  assert.deepEqual(historyOf({ ...c, state: 'done' }, 'k'), [
    { q: 'a', a: 'b' },
    { q: 'now', a: 'half' },
  ])
})

// ── the quiet words ──────────────────────────────────────────────────────────────────────────────────────────────────
test('the cost line is small and says cached when nothing was spent', () => {
  assert.equal(
    costLine({ usd: 0.0042, provider: 'claude', model: 'haiku', tokens: { input: 1500, output: 312 } }),
    '$0.0042 · haiku · 1.8k tokens',
  )
  assert.equal(costLine({ usd: 0.5, provider: 'claude' }), '$0.50 · claude')
  assert.equal(costLine({ usd: 0, provider: 'claude', cached: true }), 'cached · claude')
})
test('Esc: the menu, then the card, then the move, then the box', () => {
  assert.equal(escAction({ menu: true, card: true, note: true, focused: true }), 'close-menu')
  assert.equal(escAction({ menu: false, card: true, note: true, focused: true }), 'close-card')
  assert.equal(escAction({ menu: false, card: false, note: true, focused: true }), 'undo')
  assert.equal(escAction({ menu: false, note: false, focused: true }), 'blur')
})

// ── tokens: the cost as the server really sends it ───────────────────────────────────────────────────────────────────
test('costLine reads the real server cost: tokens is { input, output }, never printed as an object', async () => {
  const use = { usd: {}, asks: [] }
  const d: ServerDeps = {
    advanced: () => true,
    route: async () => ({ ok: true, provider: 'claude', auto: true }),
    source: async () => ({ ...emptySource(), prs: [{ id: 'a/b#1', title: 'T', state: 'open' }] }),
    overBudget: () => false,
    use: () => use,
    saved: () => {},
    addSpend: () => {},
    capUsd: () => 1,
    now: () => 0,
    ask: (async () => ({
      out: { answer: 'PR 1 waits.' },
      costUsd: 0.02,
      provider: 'claude',
      tokens: { input: 900, output: 300 },
    })) as ServerDeps['ask'],
  }
  const r = await serverAnswer({ text: 'what about pr 1', page: { view: 'inbox' } }, d)
  assert.ok(r.ok)
  const line = costLine(r.cost) // the server's own Cost, as the client takes it
  assert.equal(line, '$0.02 · claude · 1.2k tokens')
  assert.ok(!line.includes('object'))
  assert.equal(tokensOf(250), '250 tokens')
  assert.equal(tokensOf({ input: 40, output: 2 }), '42 tokens')
  assert.equal(tokensOf(undefined), '')
  assert.equal(costLine({ usd: 0, provider: 'concierge', local: true }), 'no model call')
})

// ── getting there ────────────────────────────────────────────────────────────────────────────────────────────────────
const withGo = (go: Intent | undefined): Reply => ({
  ...good,
  answer: 'PR 104.',
  intents: [],
  go,
  goWhy: 'It asks you',
})
test("goAction: the one place, through the dock's own move; what this page does not offer is nothing", () => {
  assert.deepEqual(goAction({ kind: 'open-pr', id: 'acme/web#104' }, nav()), { kind: 'pr', id: 'acme/web#104' })
  assert.equal(goAction({ kind: 'open-pr', id: 'evil/repo#1' }, nav()), undefined)
  assert.equal(goAction({ kind: 'offer', action: 'fix-ci', id: 'acme/web#104' }, nav()), undefined)
  assert.equal(goAction(undefined, nav()), undefined)
})
test('a go is performed once, as it arrives, and the card is one line (went)', async () => {
  const moves: Intent[] = []
  const a = createAssistant(async () => withGo({ kind: 'open-pr', id: 'acme/web#104' }))
  await a.ask('app:inbox', req('take me to the most important'), (g) => (moves.push(g), true))
  assert.equal(moves.length, 1)
  assert.equal(a.get()?.went, true)
  assert.equal(a.get()?.goWhy, 'It asks you')
  assert.equal(a.get()?.state, 'done')
  // the card follows the person to the page once, then goes with the next change of page
  a.forget('pr:acme/web#104')
  assert.equal(a.get()?.key, 'pr:acme/web#104')
  a.forget('app:agents')
  assert.equal(a.get(), undefined)
})
test('no move when the page does not take it: the go stays a chip, went is false', async () => {
  const a = createAssistant(async () => withGo({ kind: 'open-pr', id: 'acme/web#104' }))
  await a.ask('app:inbox', req('x'), () => false)
  assert.equal(a.get()?.went, false)
  assert.equal(a.get()?.go?.kind, 'open-pr')
})
test('a stale answer never moves anyone: replaced, stopped or closed asks do not go', async () => {
  const moves: Intent[] = []
  let release: (r: Reply) => void = noop
  const a = createAssistant((r) =>
    r.text === 'old'
      ? new Promise<Reply>((res) => {
          release = res
        })
      : Promise.resolve(good),
  )
  const old = a.ask('app:inbox', req('old'), (g) => (moves.push(g), true))
  await a.ask('app:inbox', req('new'), (g) => (moves.push(g), true)) // replaces it
  release(withGo({ kind: 'open-pr', id: 'acme/web#104' }))
  await old
  assert.equal(moves.length, 0)
  // closed before the answer came
  const b = createAssistant(() => new Promise<Reply>((res) => (release = res)))
  const p = b.ask('app:inbox', req('q'), (g) => (moves.push(g), true))
  b.close()
  release(withGo({ kind: 'open-pr', id: 'acme/web#104' }))
  await p
  assert.equal(moves.length, 0)
  // another page by then
  const c = createAssistant(() => new Promise<Reply>((res) => (release = res)))
  const q = c.ask('app:inbox', req('q'), (g) => (moves.push(g), true))
  c.forget('app:agents')
  release(withGo({ kind: 'open-pr', id: 'acme/web#104' }))
  await q
  assert.equal(moves.length, 0)
})
test('the first chip is the main one, and chips carry the item title', () => {
  const c = chipsOf(
    [
      { kind: 'open-pr', id: 'acme/web#104' },
      { kind: 'open-ticket', id: 'AC-200' },
    ],
    nav(),
  )
  assert.equal(c[0].primary, true)
  assert.ok(!c[1].primary)
  assert.equal(c[0].label, 'PR 104 · Fix the cart')
})
