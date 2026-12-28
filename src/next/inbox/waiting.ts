// The Inbox: everything that waits on you, pull requests and tickets together, ranked, one row each. Pure, so it is
// tested on its own (waiting.test.ts); the lists' own rules (what waits on you in Review, a ticket's group in Ship)
// come in as `rules`, as they do for the desk (desk.ts), so this file and the old lists can never disagree on them.
// The number of items it yields is the one count the rail's badge, the tab's title and the list's heading show.
import type { PrView, TicketView } from '../../../server/index.ts'
import { sayStanding, stateOfPr, stateOfTicket, wordOf, type Standing } from '../../../shared/workState.ts'
import { phaseDoing } from '../../phases.ts'

export type Rules = { waiting: (p: PrView) => boolean; ticketGroup: (t: TicketView) => string }
export type Item = {
  key: string // pr:<id> or ticket:<id>: a PR and a ticket can never share one
  kind: 'pr' | 'ticket'
  id: string // what the address names: owner/repo#12, AC-1
  title: string
  state: Standing // where it stands: its mark, its colour, its word (shared/workState.ts)
  why: string // the same in words, with what belongs beside it ("Threads to answer · 3")
  at: string // since when (ISO): the newest first within a rank
  rank: Rank
  ref: string // where it lives, short: app#12, AC-1
}
/** Who is asked first: the agent asks you; a run failed; your PR has feedback or red CI (or is approved: yours to merge);
 *  a PR waits for your review; then, not counted, a review you are partway through and a ticket yours to start. */
export const RANKS = ['asks', 'failed', 'yours', 'review', 'partway', 'start'] as const
export type Rank = (typeof RANKS)[number]
/** Three sections. "Needs you" is what is owed now (the agent asks, a run failed, your PR has feedback or red CI, approved
 *  and yours to merge): it is the one number (badge, tab title). "To review" is what others asked of you: its own count,
 *  beside its heading. "Up next" is what you could take when you like: quieter, and never counted. */
export const UP_NEXT: readonly Rank[] = ['partway', 'start']
export const isNext = (i: { rank: Rank }) => UP_NEXT.includes(i.rank)
export const isReview = (i: { rank: Rank }) => i.rank === 'review'
export const needsYou = <T extends { rank: Rank }>(items: T[]) => items.filter((i) => !isNext(i) && !isReview(i))
export const toReview = <T extends { rank: Rank }>(items: T[]) => items.filter(isReview)

const busy = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
const short = (repo: string) => repo.split('/')[1] ?? repo

type Placed = { rank: Rank; state: Standing; why: string }
const placed = (rank: Rank, state: Standing): Placed => ({ rank, state, why: sayStanding(state) })

/** Where a PR stands in the inbox, if it is in it: the first rule that fits, so one PR is one row. */
export function prRow(p: PrView, rules: Rules): Placed | undefined {
  if (p.closed || p.aside || busy(p)) return undefined // done, put aside, or an agent has it: nothing for you yet
  const state = stateOfPr(p)
  if (p.flow.state === 'asks') return placed('asks', state)
  if (['failed', 'tool-failed'].includes(p.flow.state) || p.status === 'failed' || p.status === 'interrupted')
    return placed('failed', state)
  if (p.mine && (p.flow.state === 'ci-failed' || rules.waiting(p))) return placed('yours', state)
  if (!p.mine && rules.waiting(p)) return placed(p.status === 'in-review' ? 'partway' : 'review', state)
  return undefined
}

export function ticketRow(t: TicketView, rules: Rules): Placed | undefined {
  if (t.dimmed || t.aside || t.busy) return undefined
  const g = rules.ticketGroup(t),
    state = stateOfTicket(t, g)
  if (g === 'needs-you') return placed('asks', state)
  if (g === 'failed') {
    const phase = t.run?.phase
    const note = phase && phase !== 'done' ? `while ${phaseDoing(phase).toLowerCase()}` : undefined
    return placed('failed', { ...state, ...(note && { note }) })
  }
  if (g === 'tend') return placed('yours', state)
  // ready to pick and nothing has touched it: no run, queued nowhere, no PR open
  if (g === 'todo' && !t.queued && !t.run && !t.prs.length) return placed('start', state)
  return undefined
}

/** Everything that waits on you, the one to take first first. Newest first within a rank. */
export function inboxOf(prs: PrView[], tickets: TicketView[], rules: Rules): Item[] {
  const out: Item[] = []
  for (const p of prs) {
    const r = prRow(p, rules)
    if (r)
      out.push({
        key: `pr:${p.id}`,
        kind: 'pr',
        id: p.id,
        title: p.title,
        at: p.updatedAt,
        ref: `${short(p.repo)}#${p.number}`,
        ...r,
      })
  }
  for (const t of tickets) {
    const r = ticketRow(t, rules)
    if (r)
      out.push({
        key: `ticket:${t.id}`,
        kind: 'ticket',
        id: t.id,
        title: t.title,
        at: t.lastComment && r.rank === 'asks' ? t.lastComment.at : t.updatedAt,
        ref: t.id,
        ...r,
      })
  }
  return out.sort(
    (a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || b.at.localeCompare(a.at) || a.key.localeCompare(b.key),
  )
}

/** What shipped today (local day of `now`): PRs of yours merged, and tickets done. */
export function shippedToday(prs: PrView[], tickets: TicketView[], now: number) {
  const day = new Date(now).toDateString(),
    today = (iso?: string) => !!iso && new Date(iso).toDateString() === day
  return (
    prs.filter((p) => p.mine && p.merged && today(p.closedAt)).length +
    tickets.filter((t) => t.closed && t.stateType !== 'canceled' && today(t.doneAt)).length
  )
}

/** What waits, for the home pane: under each of the list's counted sections ("Needs you", "To review") one line per kind
 *  that is in it, with how many and the first of its kind. The sums are the list's own counts. */
export type Kind = { label: string; n: number; first: Item }
export type Summary = { title: string; n: number; kinds: Kind[] }
export function summaryOf(items: Item[]): Summary[] {
  const group = (title: string, of: Item[]): Summary => {
    const by = new Map<string, Kind>()
    for (const i of of) {
      const label = wordOf(i.state),
        k = by.get(label)
      if (k) k.n++
      else by.set(label, { label, n: 1, first: i })
    }
    return { title, n: of.length, kinds: [...by.values()] }
  }
  return [group('Needs you', needsYou(items)), group('To review', toReview(items))].filter((g) => g.n)
}

/** After the first item, what else waits, in one plain sentence: "then 4 more questions, 1 failed run, 5 PRs with
 *  feedback". Empty when nothing is left. Counts what is "next" too, in its own words, so it says everything the list does. */
export function thenOf(rest: Pick<Item, 'rank'>[]): string {
  const WORDS: Record<Rank, [string, string]> = {
    asks: ['question', 'questions'],
    failed: ['failed run', 'failed runs'],
    yours: ['PR with feedback', 'PRs with feedback'],
    review: ['PR to review', 'PRs to review'],
    partway: ['review in progress', 'reviews in progress'],
    start: ['ticket to start', 'tickets to start'],
  }
  const parts = RANKS.map((r) => ({ r, k: rest.filter((i) => i.rank === r).length }))
    .filter((x) => x.k)
    .map(({ r, k }, i) => `${k}${i === 0 ? ' more' : ''} ${WORDS[r][k === 1 ? 0 : 1]}`)
  return parts.length ? `then ${parts.join(', ')}` : ''
}
