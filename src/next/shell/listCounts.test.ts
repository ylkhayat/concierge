// The number beside a heading of Work's lists is the server's signal: here the rows the lists draw under each heading,
// counted, against what the server says for that list, with every way a row can stand somewhere else in it (a stack, one
// you bookmarked, set aside or snoozed).
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { PrView, TicketView } from '../../../server/index.ts'
import { signalsOf } from '../../../server/signals.ts'
import { HEADING_SIGNAL, scopeKey, type Scope } from '../../../shared/signals.ts'
import { GROUPS } from '../../../shared/workState.ts'
import { drawer } from '../../dev/drawn.ts'
import { prRows, ticketRows, unitCount, type Rows } from './workRows.ts'

let prList: Awaited<ReturnType<typeof drawer>>, ticketList: Awaited<ReturnType<typeof drawer>>
before(async () => {
  prList = await drawer('src/components/PrList.tsx')
  ticketList = await drawer('src/components/ExecList.tsx')
})
after(async () => {
  await prList.close()
  await ticketList.close()
})

const at = '2026-01-10T12:00:00Z'
const pr = (repo: string, number: number, status: string, more: object = {}) =>
  ({
    id: `${repo}#${number}`,
    repo,
    number,
    title: `PR ${number}`,
    author: { login: 'dev2' },
    status,
    updatedAt: at,
    createdAt: at,
    firstSeenAt: at,
    flow: { state: 'x' },
    ...more,
  }) as unknown as PrView
const ticket = (id: string, bucket: string, more: object = {}) =>
  ({
    id,
    title: id,
    bucket,
    prs: [],
    labels: [],
    priority: 0,
    repo: 'acme/app',
    updatedAt: at,
    createdAt: at,
    ...more,
  }) as unknown as TicketView

const STATUSES =
  'ready in-review new conflict to-publish ci-failed failed interrupted approved answered clear reviewed preparing queued posting no-checkout'
const WAYS: object[] = [{}, { pinned: true }, { aside: true }, { snoozed: {} }]
const asks = { flow: { state: 'asks' } }
const prs = [
  ...STATUSES.split(' ').flatMap((s, i) =>
    WAYS.flatMap((w, k) => [
      pr('acme/app', 100 + i * 10 + k, s, { mine: true, ...w }),
      pr('acme/api', 100 + i * 10 + k, s, w),
    ]),
  ),
  // stacks: one that asks under one ready to publish, one bookmarked that failed, one with a part put away
  ...[pr('acme/app', 1, 'to-publish'), pr('acme/app', 2, 'ready', asks), pr('acme/app', 3, 'preparing')].map((p) => ({
    ...p,
    mine: true,
    stack: [{ number: 1 }, { number: 2 }, { number: 3 }],
  })),
  ...[pr('acme/app', 5, 'failed', { pinned: true }), pr('acme/app', 6, 'preparing')].map((p) => ({
    ...p,
    mine: true,
    stack: [{ number: 5 }, { number: 6 }],
  })),
  ...[pr('acme/api', 8, 'ready', { aside: true }), pr('acme/api', 9, 'new')].map((p) => ({
    ...p,
    stack: [{ number: 8 }, { number: 9 }],
  })),
] as PrView[]
const ship = { key: 'run-1', ids: ['AC-1', 'AC-2'] }
const tickets = [
  ...'needs-you tend todo in-progress stalled triage shipped handed closed'
    .split(' ')
    .flatMap((b, i) => [...WAYS, { dimmed: true }].map((w, k) => ticket(`AC-${10 + i * 10 + k}`, b, w))),
  ticket('AC-1', 'shipped', { stack: ship }),
  ticket('AC-2', 'needs-you', { stack: ship }),
]

test("each heading of a list has as many things under it as the server's signal says", () => {
  const s = signalsOf({ prs, tickets, runs: [], routed: [], now: Date.parse(at) })
  const lists: [Scope, Rows][] = [undefined, 'acme/app', 'acme/api'].flatMap((repo): [Scope, Rows][] => {
    const here = <T extends { repo?: string }>(xs: T[]) => (repo ? xs.filter((x) => x.repo === repo) : xs)
    return [
      ...(['mine', 'review'] as const).map((list): [Scope, Rows] => [
        { repo, list },
        prRows(prList.page.grouped(here(prs), '', list)),
      ]),
      [{ repo, list: 'ticket' }, ticketRows(ticketList.page.groupedTickets(here(tickets), ''))],
    ]
  })
  let seen = 0
  for (const [scope, rows] of lists)
    for (const g of GROUPS) {
      const n = unitCount(rows.find((x) => x.title === g)?.rows ?? [])
      assert.equal(s.counts[scopeKey(scope)]?.[HEADING_SIGNAL[g]] ?? 0, n, `${g} in ${scopeKey(scope)}`)
      seen += n
    }
  assert.ok(seen > 60, String(seen))
})
