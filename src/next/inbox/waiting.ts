// The Inbox: everything that waits on you, pull requests and tickets together, ranked, one row each. Pure, so it is
// tested on its own (waiting.test.ts); the lists' own rules (what waits on you in Review, a ticket's group in Ship)
// come in as `rules`, as they do for the desk (desk.ts), so this file and the old lists can never disagree on them.
// The number of items it yields is the one count the rail's badge, the tab's title and the list's heading show.
import type { PrView, TicketView } from '../../../server/index.ts'
import { phaseDoing } from '../../phases.ts'

export type Rules = { waiting: (p: PrView) => boolean; ticketGroup: (t: TicketView) => string }
/** The colour of a row's one dot: you are asked (wait), something broke (fail), yours to read (run), yours to start (idle). */
export type Tone = 'wait' | 'fail' | 'run' | 'idle'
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
function prRow(p: PrView, rules: Rules): { rank: Rank; why: string; tone: Tone } | undefined {
  if (p.closed || p.aside || busy(p)) return undefined // done, put aside, or an agent has it: nothing for you yet
  if (p.flow.state === 'asks') return { rank: 'asks', why: 'Asked you a question', tone: 'wait' }
  if (p.flow.state === 'failed' || p.status === 'failed' || p.status === 'interrupted') return { rank: 'failed', why: p.status === 'interrupted' ? 'Its run was interrupted' : 'Its run failed', tone: 'fail' }
  if (p.flow.state === 'tool-failed') return { rank: 'failed', why: 'A tool run on it failed', tone: 'fail' }
  if (p.mine && p.flow.state === 'ci-failed') return { rank: 'yours', why: 'CI is red', tone: 'fail' }
  if (p.mine && rules.waiting(p)) {
    const threads = p.awaiting || p.unresolved || 0
    return { rank: 'yours', why: threads ? `${n(threads, 'review thread')} to answer` : p.status === 'approved' ? 'Approved: yours to merge' : 'New feedback to read', tone: 'wait' }
  }
  if (!p.mine && rules.waiting(p)) return p.status === 'in-review' ? { rank: 'partway', why: 'You are partway through this review', tone: 'idle' } : { rank: 'review', why: 'Waits for your review', tone: 'run' }
  return undefined
}

function ticketRow(t: TicketView, rules: Rules): { rank: Rank; why: string; tone: Tone } | undefined {
  if (t.dimmed || t.aside || t.busy) return undefined
  const g = rules.ticketGroup(t)
  if (g === 'needs-you') return { rank: 'asks', why: 'Asked you a question', tone: 'wait' }
  if (g === 'failed') return { rank: 'failed', why: `Its run failed${t.run?.phase && t.run.phase !== 'done' ? ` while ${phaseDoing(t.run.phase).toLowerCase()}` : ''}`, tone: 'fail' }
  if (g === 'tend') {
    const red = t.pr?.ci === 'failure', threads = t.pr?.openThreads ?? 0
    return { rank: 'yours', why: red ? `CI is red on its PR${threads ? `, ${n(threads, 'thread')} to answer` : ''}` : threads ? `${n(threads, 'review thread')} to answer` : 'Its PR needs fixing', tone: red ? 'fail' : 'wait' }
  }
  // ready to pick and nothing has touched it: no run, queued nowhere, no PR open
  if (g === 'todo' && !t.queued && !t.run && !t.prs.length) return { rank: 'start', why: 'Yours to start', tone: 'idle' }
  return undefined
}

/** Everything that waits on you, the one to take first first. Newest first within a rank. */
export function inboxOf(prs: PrView[], tickets: TicketView[], rules: Rules): Item[] {
  const out: Item[] = []
  for (const p of prs) { const r = prRow(p, rules); if (r) out.push({ key: `pr:${p.id}`, kind: 'pr', id: p.id, title: p.title, at: p.updatedAt, ref: `${short(p.repo)}#${p.number}`, ...r }) }
  for (const t of tickets) { const r = ticketRow(t, rules); if (r) out.push({ key: `ticket:${t.id}`, kind: 'ticket', id: t.id, title: t.title, at: t.lastComment && r.rank === 'asks' ? t.lastComment.at : t.updatedAt, ref: t.id, ...r }) }
  return out.sort((a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || b.at.localeCompare(a.at) || a.key.localeCompare(b.key))
}

/** What shipped today (local day of `now`): PRs of yours merged, and tickets done. */
export function shippedToday(prs: PrView[], tickets: TicketView[], now: number) {
  const day = new Date(now).toDateString(), today = (iso?: string) => !!iso && new Date(iso).toDateString() === day
  return prs.filter((p) => p.mine && p.merged && today(p.closedAt)).length + tickets.filter((t) => t.closed && t.stateType !== 'canceled' && today(t.doneAt)).length
}

/** What kinds of thing wait, for the home pane: one line per kind that has any, each opening the first of its kind. */
export type Kinds = { id: 'question' | 'failed' | 'feedback' | 'merge' | 'review' | 'start'; label: string; first: Item; n: number }
export function kindsOf(items: Item[]): Kinds[] {
  const of = (i: Item): Kinds['id'] => i.rank === 'asks' ? 'question' : i.rank === 'failed' ? 'failed' : i.rank === 'yours' ? (i.why.startsWith('Approved') ? 'merge' : 'feedback') : i.rank === 'review' ? 'review' : 'start'
  const text: Record<Kinds['id'], (k: number) => string> = {
    question: (k) => `${k} ${k === 1 ? 'question' : 'questions'} from ${k === 1 ? 'an agent' : 'agents'}`,
    failed: (k) => `${k} failed ${k === 1 ? 'run' : 'runs'}`,
    feedback: (k) => `${k} ${k === 1 ? 'PR' : 'PRs'} with feedback`,
    merge: (k) => `${k} ready to merge`,
    review: (k) => `${k} ${k === 1 ? 'PR' : 'PRs'} to review`,
    start: (k) => `${k} to start`,
  }
  const out = new Map<Kinds['id'], Kinds>()
  for (const i of items) { const id = of(i), k = out.get(id); if (k) k.n++; else out.set(id, { id, label: '', first: i, n: 1 }) }
  const order = Object.keys(text)
  const all = [...out.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((k) => ({ ...k, label: text[k.id](k.n) }))
  const lead = all.filter((k) => k.id !== 'start')
  return lead.length ? lead : all // what could be started is a line only when nothing else is
}
