// The signals from the records (shared/signals.ts names them): one pure function, for every repository, every list and
// in total, and the push that says them to the open pages only when their content changed. Which records: the lists as
// the pages have them, the front desk's ledger of agents and the words it holds (app/signals.ts reads them).
import type { Journey, Routed } from '../shared/frontDesk.ts'
import { piecesOf, shippedToday, type InboxPr, type InboxTicket, type Piece } from '../shared/inbox.ts'
import { HEADING_SIGNAL, scopeKey, type Next, type Scope, type SignalName, type Signals } from '../shared/signals.ts'
import type { AnyState } from '../shared/workState.ts'

export type Records = {
  prs: readonly InboxPr[]
  tickets: readonly InboxTicket[]
  /** `waits`: its run ended, and a job, a watch or a command it left goes on */
  ledger: readonly (Pick<Journey, 'kind' | 'id' | 'state'> & { waits?: boolean })[]
  routed: readonly Pick<Routed, 'verdict'>[]
  now: number
}

/** The scopes a thing counts in: its repository and its lists, each alone, together, and everything. */
function scopesOf(repo: string | undefined, lists: Scope['list'][]): string[] {
  const all = [undefined, ...lists]
  return [...all.map((list) => scopeKey({ list })), ...(repo ? all.map((list) => scopeKey({ repo, list })) : [])]
}
const listsOf = (p: Pick<Piece, 'kind' | 'mine'>): Scope['list'][] =>
  p.kind === 'ticket' ? ['ticket'] : ['pr', p.mine ? 'mine' : 'review']

/** What will need you soonest: yours to merge now, then what an agent is at, what waits, what could start, what others have. */
const SOONEST: AnyState[] = [
  'approved',
  'publishing',
  'working',
  'waiting',
  'queued',
  'replanning',
  'notstarted',
  'reviewers',
]
const soon = (p: Piece) => SOONEST.indexOf(p.state.state)

const AGENT: Partial<Record<Journey['state'], SignalName>> = { running: 'agents-working', queued: 'agents-queued' }

export function signalsOf(r: Records): Signals {
  const counts: Signals['counts'] = {},
    next: Signals['next'] = {}
  const add = (name: SignalName, scopes: string[]) => {
    for (const s of scopes) {
      const c = (counts[s] ??= {})
      c[name] = (c[name] ?? 0) + 1
    }
  }
  const pieces = piecesOf(r.prs, r.tickets)
  for (const p of pieces) if (p.heading) add(HEADING_SIGNAL[p.heading], scopesOf(p.repo, listsOf(p)))
  const explained = new Set(r.prs.filter((p) => p.explain?.state === 'done').map((p) => p.id))
  for (const p of pieces)
    if (p.kind === 'pr' && p.heading === 'Needs you' && explained.has(p.id))
      add('to-read', scopesOf(p.repo, listsOf(p)))

  const shipped = shippedToday(r.prs, r.tickets, r.now)
  for (const p of shipped.prs) add('shipped-today', scopesOf(p.repo, listsOf({ kind: 'pr', mine: true })))
  for (const t of shipped.tickets) add('shipped-today', scopesOf(t.repo, listsOf({ kind: 'ticket', mine: true })))

  // an agent that asks is not counted here: its work is, under Needs you
  const repoOf = new Map(r.tickets.map((t) => [t.id, t.repo]))
  for (const j of r.ledger) {
    const name = AGENT[j.state] ?? (j.state === 'idle' && j.waits ? 'agents-waiting' : undefined)
    if (!name) continue
    const repo = j.kind === 'ticket' ? repoOf.get(j.id) : j.id.includes('#') ? j.id.split('#')[0] : undefined
    add(name, scopesOf(repo, []))
  }
  for (const m of r.routed) if (m.verdict === 'held') add('held', scopesOf(undefined, []))

  // (the one that has stood there longest first: it is the nearest to its end)
  const line = pieces
    .filter((p) => soon(p) >= 0)
    .sort((a, b) => soon(a) - soon(b) || a.at.localeCompare(b.at) || a.key.localeCompare(b.key))
  for (const { key, kind, mine, id, ref, title, why, repo } of line)
    for (const s of scopesOf(repo, listsOf({ kind, mine })))
      next[s] ??= { key, kind, id, ref, title, why } satisfies Next
  return { counts, next }
}

type Send = (data: string) => void
/**
 * The push: each page is sent the signals when it joins, and again only when what they say changed. `self`: a page
 * that shows this machine's work only (app/scopeView.ts scopeOf).
 */
export function signalsPush(read: (self: boolean) => Signals) {
  const pages = new Map<Send, boolean>()
  const last = new Map<boolean, string>()
  const say = (self: boolean) => {
    const data = JSON.stringify(read(self))
    if (data === last.get(self)) return
    last.set(self, data)
    for (const [send, s] of pages) if (s === self) send(data)
  }
  const refresh = () => {
    for (const self of new Set(pages.values())) say(self)
  }
  return {
    refresh,
    /** Whether anybody listens (none: nothing is worked out). */
    open: () => pages.size > 0,
    join(send: Send, self: boolean) {
      say(self) // brought up to date for the pages already there, then given to this one
      pages.set(send, self)
      send(last.get(self)!)
    },
    leave: (send: Send) => void pages.delete(send),
  }
}
