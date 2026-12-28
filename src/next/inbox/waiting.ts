// The Inbox: everything that waits on you, pull requests and tickets together, ranked, one row each. Pure, so it is
// tested on its own (waiting.test.ts); the lists' own rules (what waits on you in Review, a ticket's group in Ship)
// come in as `rules`, as they do for the desk (desk.ts), so this file and the old lists can never disagree on them.
// The number of items it yields is the one count the rail's badge, the tab's title and the list's heading show.
import type { PrView, TicketView } from '../../../server/index.ts'
import { phaseDoing } from '../../phases.ts'

export type Rules = { waiting: (p: PrView) => boolean; ticketGroup: (t: TicketView) => string }
/** The colour of a row's one dot: it waits on you (wait), something broke (fail), an agent is on it (run), yours to start (idle). */
export type Tone = 'wait' | 'fail' | 'run' | 'idle' | 'ok'
export type Item = {
  key: string // pr:<id> or ticket:<id>: a PR and a ticket can never share one
  kind: 'pr' | 'ticket'
  id: string // what the address names: owner/repo#12, AC-1
  title: string
  why: string // why it waits, in plain words
  tone: Tone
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

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const busy = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
const short = (repo: string) => repo.split('/')[1] ?? repo

/** Where a PR stands in the inbox, if it is in it: the first rule that fits, so one PR is one row. */
export function prRow(p: PrView, rules: Rules): { rank: Rank; why: string; tone: Tone } | undefined {
  if (p.closed || p.aside || busy(p)) return undefined // done, put aside, or an agent has it: nothing for you yet
  if (p.flow.state === 'asks') return { rank: 'asks', why: 'Asked you a question', tone: 'wait' }
  if (p.flow.state === 'failed' || p.status === 'failed' || p.status === 'interrupted')
    return {
      rank: 'failed',
      why: p.status === 'interrupted' ? 'Its run was interrupted' : 'Its run failed',
      tone: 'fail',
    }
  if (p.flow.state === 'tool-failed') return { rank: 'failed', why: 'A tool run on it failed', tone: 'fail' }
  if (p.mine && p.flow.state === 'ci-failed') return { rank: 'yours', why: 'CI is red', tone: 'fail' }
  if (p.mine && rules.waiting(p)) {
    const threads = p.awaiting || p.unresolved || 0
    return {
      rank: 'yours',
      why: threads
        ? `${n(threads, 'review thread')} to answer`
        : p.status === 'approved'
          ? 'Approved: yours to merge'
          : 'New feedback to read',
      tone: 'wait',
    }
  }
  if (!p.mine && rules.waiting(p))
    return p.status === 'in-review'
      ? { rank: 'partway', why: 'You are partway through this review', tone: 'idle' }
      : { rank: 'review', why: 'Waits for your review', tone: 'wait' }
  return undefined
}

export function ticketRow(t: TicketView, rules: Rules): { rank: Rank; why: string; tone: Tone } | undefined {
  if (t.dimmed || t.aside || t.busy) return undefined
  const g = rules.ticketGroup(t)
  if (g === 'needs-you') return { rank: 'asks', why: 'Asked you a question', tone: 'wait' }
  if (g === 'failed')
    return {
      rank: 'failed',
      why: `Its run failed${t.run?.phase && t.run.phase !== 'done' ? ` while ${phaseDoing(t.run.phase).toLowerCase()}` : ''}`,
      tone: 'fail',
    }
  if (g === 'tend') {
    const red = t.pr?.ci === 'failure',
      threads = t.pr?.openThreads ?? 0
    return {
      rank: 'yours',
      why: red
        ? `CI is red on its PR${threads ? `, ${n(threads, 'thread')} to answer` : ''}`
        : threads
          ? `${n(threads, 'review thread')} to answer`
          : 'Its PR needs fixing',
      tone: red ? 'fail' : 'wait',
    }
  }
  // ready to pick and nothing has touched it: no run, queued nowhere, no PR open
  if (g === 'todo' && !t.queued && !t.run && !t.prs.length)
    return { rank: 'start', why: 'Yours to start', tone: 'idle' }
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

/** What kind a row is, in the words the rows use (without the numbers, the phase and the ticket's PR): "2 review threads
 *  to answer" and "CI is red on its PR, 1 thread to answer" are two kinds, "Review threads to answer" and "CI is red". */
export function kindWords(why: string): string {
  if (/review threads? to answer/.test(why)) return 'Review threads to answer'
  return why.replace(/ while .*$/, '').replace(/ on its PR.*$/, '')
}

/** What waits, for the home pane: under each of the list's counted sections ("Needs you", "To review") one line per kind
 *  that is in it, with how many and the first of its kind. The sums are the list's own counts. */
export type Kind = { label: string; tone: Tone; n: number; first: Item }
export type Summary = { title: string; n: number; kinds: Kind[] }
export function summaryOf(items: Item[]): Summary[] {
  const group = (title: string, of: Item[]): Summary => {
    const by = new Map<string, Kind>()
    for (const i of of) {
      const label = kindWords(i.why),
        k = by.get(label)
      if (k) k.n++
      else by.set(label, { label, tone: i.tone, n: 1, first: i })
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
