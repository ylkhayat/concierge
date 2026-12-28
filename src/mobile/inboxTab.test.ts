// The phone's Inbox, drawn: its place and its number in the tab bar, that it lists what the shared rules list and
// under their headings (one it has never heard of too), what a row offers, and where Standup went.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { PrView, TicketView } from '../../server/index.ts'
import { signalsOf } from '../../server/signals.ts'
import { closedGroups, entriesOf, inList, isYours, unitsOf } from '../../shared/inbox.ts'
import { drawer } from '../dev/drawn.ts'

let app: Awaited<ReturnType<typeof drawer>>, tab: typeof app, parts: typeof app
before(async () => {
  app = await drawer('src/mobile/MobileApp.tsx')
  tab = await drawer('src/mobile/InboxTab.tsx')
  parts = await drawer('src/mobile/parts.tsx')
})
after(() => Promise.all([app, tab, parts].map((d) => d?.close())))

const at = '2026-01-10T12:00:00Z',
  now = Date.parse(at)
const pr = (number: number, status: string, more: object = {}) =>
  ({
    id: `acme/app#${number}`,
    repo: 'acme/app',
    number,
    title: `The change ${number}`,
    url: `https://github.com/acme/app/pull/${number}`,
    author: { login: 'me' },
    mine: true,
    status,
    missing: [],
    updatedAt: at,
    createdAt: at,
    firstSeenAt: at,
    flow: { state: 'x' },
    ...more,
  }) as unknown as PrView
const ticket = (id: string, bucket: string) =>
  ({ id, title: `The task ${id}`, bucket, prs: [], labels: [], repo: 'acme/app', updatedAt: at, createdAt: at }) as unknown as TicketView // prettier-ignore

const asks = pr(2, 'ready', { flow: { state: 'asks', next: 'answer' } })
const WORK = {
  prs: [
    pr(1, 'to-publish', { held: { fixes: 2, replies: 1 }, flow: { state: 'fixed', next: 'publish' } }),
    asks,
    pr(3, 'ci-failed', { flow: { state: 'ci-failed', next: 'fix-ci' } }),
    pr(4, 'preparing', { job: { state: 'running' } }),
    pr(5, 'approved'),
    pr(6, 'answered'),
    pr(7, 'new', { awaiting: 1, aside: true }),
  ],
  tickets: [ticket('AC-1', 'needs-you')],
}
const reads = ({ prs, tickets }: { prs: PrView[]; tickets: TicketView[] }) => ({
  'live/prs': prs,
  'live/exec': { tickets },
  'live/signals': signalsOf({ prs, tickets, runs: [], routed: [], now }),
})
const nothing = () => {}
const draw = (work: typeof WORK) =>
  tab.draw('InboxTab', { now, onOpen: nothing, onMenu: nothing, onRefresh: nothing, top: 0 }, reads(work))
const words = (html: string) => html.replace(/<[^>]*>/g, '')
/** The headings over the rows, each with its number. */
const heads = (html: string) => [...html.matchAll(/class="[^"]*ios-group-h[^>]*>(.*?)<\/button>/gs)].map((m) => words(m[1])) // prettier-ignore

test('the tab bar: the Inbox first, with what waits on you on it, and no Standup', () => {
  const bar = app.draw('MobileApp', {}, reads(WORK)).match(/aria-label="Tabs">(.*?)<\/nav>/s)![1]
  const tabs = [...bar.matchAll(/<button\b[^>]*>(.*?)<\/button>/gs)].map((m) => m[1])
  assert.deepEqual(
    tabs.map((t) => words(t).replace(/\d+$/, '')),
    ['Inbox', 'Tickets', 'PRs', 'Read', 'Agents'],
  )
  assert.match(tabs[0], /data-signal="waiting-on-you" data-scope="all"[^>]*>4</)
  assert.match(bar, /aria-current="page"[^>]*>(?:(?!<\/button>).)*Inbox/s, 'the app opens on it the first time')
})

test('it lists what the shared rules list, under their headings, each with its signal', () => {
  const html = draw(WORK),
    all = unitsOf(entriesOf(WORK.prs, WORK.tickets))
  const open = inList(all).filter(isYours)
  assert.deepEqual(heads(html), [
    'Ready to publish1',
    'Needs you2',
    'Failing1',
    ...closedGroups(all).map((g) => `${g.group}${g.items.length}`),
    'Set aside and snoozed',
  ])
  for (const i of open) assert.ok(html.includes(i.title), `${i.title} is a row`)
  for (const i of all.filter((i) => !open.includes(i))) assert.ok(!html.includes(i.title), `${i.title} is folded away`)
})

test('a heading the shared rules gain is drawn, with its rows, though the phone never heard of it', async () => {
  const state = await tab.load('shared/workState.ts'),
    inbox = await tab.load('shared/inbox.ts')
  const was = state.WORK_STATES.asks.group
  state.GROUPS.unshift('Made up')
  inbox.YOURS.unshift('Made up')
  state.WORK_STATES.asks.group = 'Made up'
  try {
    const html = draw({ prs: [asks], tickets: [] })
    assert.deepEqual(heads(html), ['Made up'])
    assert.match(html, /The change 2/)
  } finally {
    state.GROUPS.shift()
    inbox.YOURS.shift()
    state.WORK_STATES.asks.group = was
  }
})

test('nothing needs you: said once, in the words of the signals, with what goes on folded under it', () => {
  const html = draw({ prs: [pr(4, 'preparing', { job: { state: 'running' } })], tickets: [] })
  assert.match(words(html), /Nothing needs you.*1 is moving without you/s)
  assert.deepEqual(heads(html), ['Working1'])
})

test('no work at all is said, and nothing is said before the lists are in', () => {
  assert.match(words(draw({ prs: [], tickets: [] })), /No open work yet/)
  const early = tab.draw('InboxTab', { now, onOpen: nothing, onMenu: nothing, onRefresh: nothing, top: 0 })
  assert.doesNotMatch(words(early), /No open work|Nothing needs you/)
})

test('a button that can do nothing now opens the item, and says so', () => {
  const run = { word: 'Fix CI', tip: '', look: 'act', write: { path: '/x', body: {} } }
  assert.equal(tab.page.onPhone(run), run)
  const off = tab.page.onPhone({ ...run, off: 'No machine is on' })
  assert.equal(off.word, 'Open')
  assert.ok(!off.off && !off.write)
})

test('Standup is in the menu', () => {
  const html = parts.draw('MenuSheet', { open: true, theme: 'dark', setTheme: nothing, onStandup: nothing })
  assert.match(html, /<button\b[^>]*>(?:(?!<\/button>).)*Standup/s)
})
