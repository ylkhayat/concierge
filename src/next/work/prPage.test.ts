// The page of a pull request, drawn whole: the button its next step asks for is there to press.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { PrView } from '../../lib.ts'
import { buttonsOf, drawer } from '../../dev/drawn.ts'

let page: Awaited<ReturnType<typeof drawer>>
before(async () => {
  page = await drawer('src/next/work/PrPage.tsx')
})
after(() => page.close())

const at = '2026-12-01T10:00:00.000Z'
/** Yours, with fixes held for Publish. */
const held = {
  id: 'acme/app#103',
  repo: 'acme/app',
  number: 103,
  title: 'Pause a seat',
  url: 'https://github.com/acme/app/pull/103',
  author: { login: 'dev1', avatar: '' },
  base: 'main',
  head: 'pause',
  headSha: 'abc1234',
  additions: 1,
  deletions: 1,
  changedFiles: 1,
  createdAt: at,
  updatedAt: at,
  mine: true,
  status: 'in-review',
  missing: [],
  linked: [],
  background: 0,
  flow: { state: 'fixed', step: 3, why: 'The fixes wait for Publish.', next: 'publish', also: [] },
} as unknown as PrView
const nothing = () => {}
const draw = (pr: PrView, reads?: Record<string, unknown>, prs = [pr]) =>
  page.draw(
    'NextPrThread',
    {
      pr,
      prs,
      feed: [],
      now: Date.parse(at),
      toast: nothing,
      onBack: nothing,
      onSelect: nothing,
      onOpenLinked: nothing,
    },
    reads,
  )
// (the button holds every word it will say, in one place: the one shown is the one not hidden)
const publishes = (html: string) =>
  [...html.matchAll(/<button[^>]*btn-publish[\s\S]*?<\/button>/g)].map(
    (m) => /pub-form"><span class="pub-mark">[\s\S]*?<\/span>([^<]+)<\/span>/.exec(m[0])?.[1] ?? '',
  )
const next = (directions: unknown[]) => ({
  [`/prs/${encodeURIComponent(held.id)}/next`]: {
    turn: 't1',
    now: { who: 'you', state: 'ready', line: 'Ready to publish', tone: 'wait' },
    steps: { source: 'agent', directions },
  },
})

test('Publish is a button when it is next and no direction offers it', () => {
  const conflict = { ...held, mergeable: 'CONFLICTING' } as PrView
  const rebase = {
    title: 'Rebase #103',
    by: 'concierge',
    steps: [{ id: 'a', act: 'action', action: 'smart-rebase', text: 'Rebase #103', need: 'must' }],
  }
  assert.deepEqual(publishes(draw(conflict, next([rebase]))), ['Publish'], 'held fixes on a conflict')
  assert.deepEqual(publishes(draw(held, next([]))), ['Publish'], 'nothing is offered')
  assert.deepEqual(publishes(draw(held)), ['Publish'], 'the offer is not read yet')
})

test('Publish is a button on a stacked pull request behind the one below it', () => {
  const below = { ...held, id: 'acme/app#102', number: 102, head: 'seats' } as PrView
  const top = {
    ...held,
    base: 'seats',
    behindBase: true,
    stack: [below, held].map((p) => ({ repo: p.repo, number: p.number, title: p.title, author: 'dev1', url: p.url })),
  } as unknown as PrView
  assert.deepEqual(publishes(draw(top, next([]), [below, top])), ['Publish'])
})

test('where the code departs from a convention is read in Check, or in crit when crit holds the review', () => {
  const review = {
    ...held,
    mine: false,
    status: 'reviewed',
    crit: { drift: 2, live: true, port: 4870, aiComments: 2, unresolved: 2 },
    flow: { state: 'to-review', step: 3, why: 'Reviewed: your call', next: 'post', also: [] },
  }
  const opens = (pr: object) => buttonsOf(draw(pr as PrView)).filter((b) => /^Open (Norms|Check|crit)$/.test(b))
  const job = { kind: 'review', state: 'done', startedAt: at, endedAt: at, sessionId: 'session-1' }
  assert.deepEqual(opens({ ...review, critOff: true, job: { ...job, critKey: 'cc-acme-app-103' } }), ['Open Check'])
  assert.deepEqual(opens({ ...review, job: { ...job, critKey: 'k1' } }), ['Open crit'])
  const down = { ...review.crit, live: false }
  assert.deepEqual(opens({ ...review, crit: down, job: { ...job, critKey: 'k1' } }), [], 'crit is not up: no way in')
})
