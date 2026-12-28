// What the Inbox holds, and what every count of it means, said once: each pull request and ticket as one piece of work,
// with its state (workState.ts), the heading that state stands under, and its place in the Inbox if it waits on you.
// The server counts these pieces (server/signals.ts) and the page lists them (src/next/inbox/), so the rows under a
// heading and the number beside it are one set. Pure (inbox.test.ts).
import { phaseDoing } from '../src/phases.ts'
import {
  groupOfState,
  orderOf,
  sayStanding,
  stateOfPr,
  stateOfTicket,
  type GroupName,
  type PrFacts,
  type Standing,
  type TicketFacts,
} from './workState.ts'

/** What is read of a pull request and of a ticket: fields the server sends with them (PrView and TicketView have them all). */
export type InboxPr = PrFacts & {
  id: string
  repo: string
  number: number
  title: string
  updatedAt: string
  aside?: boolean
  closedAt?: string
  explain?: { state?: string }
}
export type InboxTicket = TicketFacts & {
  id: string
  title: string
  updatedAt: string
  repo?: string
  aside?: boolean
  dimmed?: boolean
  closed?: boolean
  doneAt?: string
  stateType?: string
  prs: unknown[]
  run?: { state?: string; phase?: string }
  lastComment?: { at: string }
}

/** The headings whose work waits on you: these are the Inbox. Under the others nothing is asked of you now. */
export const OWED: readonly GroupName[] = ['Ready to publish', 'Needs you', 'Failing']

/** What kind of move an item of the Inbox is. The last two are "up next": yours to take when you like, never counted. */
export const RANKS = ['publish', 'asks', 'failed', 'yours', 'review', 'partway', 'merge', 'start'] as const
export type Rank = (typeof RANKS)[number]
export const UP_NEXT: readonly Rank[] = ['merge', 'start']
export const isNext = (i: { rank: Rank }) => UP_NEXT.includes(i.rank)
export const isReview = (i: { rank: Rank }) => i.rank === 'review' || i.rank === 'partway'

export type Piece = {
  key: string // pr:<id> or ticket:<id>: a PR and a ticket can never share one
  kind: 'pr' | 'ticket'
  mine: boolean // a ticket, and a pull request of yours; not one you review
  id: string // what the address names: owner/repo#12, AC-1
  repo?: string
  title: string
  state: Standing // where it stands: its mark, its colour, its word
  why: string // the same in words, with what belongs beside it ("Threads to answer · 3")
  heading?: GroupName
  rank?: Rank // its place in the Inbox; none: it is not in it
  at: string // since when (ISO)
  ref: string // where it lives, short: app#12, AC-1
}
export type Item = Piece & { rank: Rank }

/** A ticket's own group, from the facts: an agent has it, its last run failed and nothing moved since, or its bucket. */
export const ticketGroupOf = (t: TicketFacts): string =>
  t.busy
    ? 'running'
    : !t.queued && t.run?.state === 'failed' && ['in-progress', 'stalled', 'todo'].includes(t.bucket)
      ? 'failed'
      : t.bucket

const RANK_OF: Partial<Record<Standing['state'], Rank>> = {
  publish: 'publish',
  asks: 'asks',
  cut: 'failed',
  failed: 'failed',
  threads: 'yours',
  rebase: 'yours',
  ci: 'yours',
  toreview: 'review',
}

export function prRow(p: InboxPr): Item | undefined {
  const x = prPiece(p)
  return x?.rank && (x as Item)
}
export function ticketRow(t: InboxTicket): Item | undefined {
  const x = ticketPiece(t)
  return x?.rank && (x as Item)
}

/** A pull request as a piece of work; none once it is closed or set aside. */
export function prPiece(p: InboxPr): Piece | undefined {
  if (p.closed || p.aside) return undefined
  const state = stateOfPr(p)
  const rank =
    state.state === 'reviewed'
      ? p.mine
        ? 'yours'
        : p.status === 'in-review'
          ? 'partway'
          : 'review'
      : state.state === 'approved' && p.mine
        ? 'merge'
        : RANK_OF[state.state]
  return {
    key: `pr:${p.id}`,
    kind: 'pr',
    mine: !!p.mine,
    id: p.id,
    repo: p.repo,
    title: p.title,
    state,
    why: sayStanding(state),
    heading: groupOfState(state.state),
    ...(rank && { rank }),
    at: p.updatedAt,
    ref: `${p.repo.split('/')[1] ?? p.repo}#${p.number}`,
  }
}

/** A ticket as a piece of work; none once it is done, dimmed or set aside. */
export function ticketPiece(t: InboxTicket): Piece | undefined {
  if (t.dimmed || t.aside || (t.bucket === 'closed' && !t.busy)) return undefined
  const group = ticketGroupOf(t),
    at = stateOfTicket(t, group),
    phase = group === 'failed' && t.run?.phase !== 'done' ? t.run?.phase : undefined
  const state = phase ? { ...at, note: `while ${phaseDoing(phase).toLowerCase()}` } : at
  // ready to pick and nothing has touched it: no run, queued nowhere, no PR open
  const rank = state.state === 'notstarted' && !t.run && !t.prs.length ? 'start' : RANK_OF[state.state]
  return {
    key: `ticket:${t.id}`,
    kind: 'ticket',
    mine: true,
    id: t.id,
    ...(t.repo && { repo: t.repo }),
    title: t.title,
    state,
    why: sayStanding(state),
    heading: groupOfState(state.state),
    ...(rank && { rank }),
    at: t.lastComment && rank === 'asks' ? t.lastComment.at : t.updatedAt,
    ref: t.id,
  }
}

export const piecesOf = (prs: readonly InboxPr[], tickets: readonly InboxTicket[]): Piece[] =>
  [...prs.map(prPiece), ...tickets.map(ticketPiece)].filter((x): x is Piece => !!x)

/** Everything that waits on you, in the order of the headings and the states under them (workState.ts), the newest
 *  first within a state; then what is up next. */
export const inboxOf = (prs: readonly InboxPr[], tickets: readonly InboxTicket[]): Item[] =>
  piecesOf(prs, tickets)
    .filter((x): x is Item => !!x.rank)
    .sort(
      (a, b) =>
        Number(isNext(a)) - Number(isNext(b)) ||
        orderOf(a.state.state) - orderOf(b.state.state) ||
        b.at.localeCompare(a.at) ||
        a.key.localeCompare(b.key),
    )

/** What shipped today (local day of `now`): PRs of yours merged, and tickets done. */
export function shippedToday<P extends InboxPr, T extends InboxTicket>(
  prs: readonly P[],
  tickets: readonly T[],
  now: number,
) {
  const day = new Date(now).toDateString(),
    today = (iso?: string) => !!iso && new Date(iso).toDateString() === day
  return {
    prs: prs.filter((p) => p.mine && p.merged && today(p.closedAt)),
    tickets: tickets.filter((t) => t.closed && t.stateType !== 'canceled' && today(t.doneAt)),
  }
}
