// What the dock reads from a thread's /next, as pure functions (now.test.ts): which of its states the Next card is in,
// the header pill's word for the Now line, and how long something has been going. One reading, so the card, the line
// and the pill can't each decide for themselves (a watch used to say "The agent is working", a go's footer counted
// steps the header knew nothing of).
import type { Gone, Now, Offered, Replan } from '../server/contract.ts'
import type { Go } from '../server/moves.ts'
import type { NextSteps } from '../server/next.ts'

/** A thread's /next (GET /prs/:id/next, /exec/:run/next), and what a refused Go carries in its body. */
export type NextView = {
  pending?: true
  ask?: string // not read yet: POSTing `ask` reads it, and may cost a small model call
  steps: (Omit<NextSteps, 'directions'> & { directions?: Offered[] }) | null
  turn?: string // the card's id: sent back with a Go, and new whenever the offer changes
  gone?: Gone[]
  now?: Now
  replan?: Replan
  go?: Go
  driver?: { kind: 'pr' | 'run'; key: string; label: string }
  handed?: { to: number[]; at: string }
  board?: 1 | 2 // this server takes words said on the Board (shared/board.ts): the page may send `board` with them; 2: with `tour: true`, and the answer comes as a tour
}

const RUNS = new Set(['started', 'running', 'held'])
/** A go with a step Concierge still runs or holds. */
export const goLive = (g?: Go) => !!g?.steps.some((x) => RUNS.has(x.state))

/**
 * The Next card's state, one at a time:
 * loading (nothing read yet) · going (a go under way: its steps in place) · unread (the answer isn't read: a button
 * reads it, never the page) · replanning (the old directions locked) · working (the agent works: its last offer folds
 * to one read-only line) · offered · empty.
 */
export type CardMode = 'loading' | 'going' | 'unread' | 'replanning' | 'working' | 'offered' | 'empty'
export function cardMode(v: NextView | undefined, o: { starting?: boolean; busy?: boolean } = {}): CardMode {
  if (o.starting) return 'going' // your click, before the server's answer
  if (!v) return 'loading'
  if (goLive(v.go)) return 'going'
  if (v.pending) return 'unread'
  if (v.replan?.state === 'running' || v.now?.state === 'replanning') return 'replanning'
  // `busy`: the page's own word for it while /next carries no `now`
  // (Concierge running something, the agent to be woken after: the same, nothing to choose until it ends)
  if (
    v.now
      ? (v.now.who === 'agent' && (v.now.state === 'working' || v.now.state === 'queued')) ||
        (v.now.who === 'concierge' && v.now.state === 'running')
      : o.busy
  )
    return 'working'
  return v.steps?.directions?.length ? 'offered' : 'empty'
}

/** The directions the card lists: the offer, and before it a go's own direction when the offer no longer has it but
 *  it still runs or left a failed step (its rows, from the go itself: a bare count said nothing of what). */
export function listed(v: NextView | undefined): Offered[] {
  const offered = v?.steps?.directions ?? [],
    g = v?.go
  if (!g || offered.some((d) => d.title === g.dir) || !(goLive(g) || g.steps.some((x) => x.state === 'failed')))
    return offered
  return [
    {
      title: g.dir,
      by: 'agent',
      steps: g.steps.map((x, i) => ({
        ...(x.move ?? { act: x.act, text: x.text, need: 'must' as const }),
        id: `go:${i}`,
      })),
    },
    ...offered,
  ]
}

/** What the offer asks of you: its decide steps' questions, each once (the cards list them as still open). */
export const asksOf = (v: NextView | undefined): string[] => [
  ...new Set((v?.steps?.directions ?? []).flatMap((d) => d.steps.filter((x) => x.act === 'decide').map((x) => x.text))),
]

/** The answers the agent itself listed for its question (its decide step's options, its own pick marked), when it asks
 *  one thing: each can be given with one press. Two questions at once, or none, list nothing: those are answered in
 *  words. Read from the step's fields, never from how its text is worded. */
export type Answer = { label: string; say: string; recommended: boolean }
export function answersOf(v: NextView | undefined): Answer[] {
  const asked = new Map<string, Answer[]>()
  for (const d of v?.steps?.directions ?? [])
    for (const x of d.steps)
      if (x.act === 'decide' && !asked.has(x.text))
        asked.set(
          x.text,
          (x.options ?? []).map((o) => ({ label: o.label, say: o.reply ?? o.label, recommended: !!o.recommended })),
        )
  return asked.size === 1 ? [...asked.values()][0] : []
}

/** The Now line in two words, for the header's pill: the same reading, shorter. Undefined: the pill keeps its own. */
export function shortNow(n: Now | undefined): string | undefined {
  if (!n?.line) return undefined
  if (n.state === 'replanning') return 'Re-planning'
  if (n.state === 'failed') return 'Failed'
  if (n.state === 'done') return /\bmerged\b/i.test(n.line) ? 'Merged' : /\bclosed\b/i.test(n.line) ? 'Closed' : 'Done'
  if (n.who === 'agent') return n.state === 'queued' ? 'Queued' : 'Agent working'
  if (n.who === 'concierge') return n.state === 'queued' ? 'Concierge queued' : 'Concierge running'
  if (n.who === 'you') return n.state === 'asks' ? 'Waits on you' : n.state === 'ready' ? 'Ready for you' : undefined
  if (n.who === 'reviewers') return 'With reviewers'
  return undefined
}

/** "12s", "4m", "1h 05m": how long since `since`. */
export function elapsed(since: string | undefined, now: number): string {
  const t = since ? Date.parse(since) : NaN
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  return s < 60
    ? `${s}s`
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}
