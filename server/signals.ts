// The signals from the records (shared/signals.ts names them): one pure function, for every repository, every list and
// in total, and the push that says them to the open pages only when their content changed. Which records: the lists as
// the pages have them, the runs of the agents and the words the front desk holds, the alerts (app/signals.ts reads them).
import type { Routed } from '../shared/frontDesk.ts'
import { countsOf, type AlertSeen } from '../shared/alerts.ts'
import { agentSection, agentsIn, workOf, type AgentRun } from '../shared/agents.ts'
import {
  entriesOf,
  inList,
  isYours,
  likelyNext,
  listHeading,
  shippedToday,
  ticketUnits,
  unitsOf,
  type InboxPr,
  type InboxTicket,
  type Unit,
} from '../shared/inbox.ts'
import {
  AGENT_SIGNAL,
  AWAY_SIGNAL,
  HEADING_SIGNAL,
  prStack,
  scopeKey,
  ticketStack,
  type Scope,
  type SignalName,
  type Signals,
} from '../shared/signals.ts'
import { GROUPS } from '../shared/workState.ts'
import type { Meanwhile } from './whileAway.ts'

const AWAYS = Object.keys(AWAY_SIGNAL) as (keyof typeof AWAY_SIGNAL)[]

export type Records = {
  prs: readonly InboxPr[]
  tickets: readonly InboxTicket[]
  /** the runs, as GET /running lists them */
  runs: readonly AgentRun[]
  routed: readonly Pick<Routed, 'verdict'>[]
  alerts?: readonly AlertSeen[]
  /** what Setup lists (shared/setup.ts), and the repositories Concierge works in: it belongs to none, so it is under
   *  every one */
  setup?: readonly unknown[]
  repos?: readonly string[]
  /** what ended while you were away (whileAway.ts) */
  away?: Meanwhile
  now: number
}

const LISTS = [undefined, 'pr', 'mine', 'review', 'ticket'] as const satisfies Scope['list'][]
const inPrList = (p: InboxPr, list: Scope['list']) =>
  list !== 'ticket' && (!list || list === 'pr' || !!p.mine === (list === 'mine'))

export function signalsOf(r: Records): Signals {
  const counts: Signals['counts'] = {},
    next: Signals['next'] = {}
  const add = (name: SignalName, scope: Scope, n = 1) => {
    if (!n) return
    const c = (counts[scopeKey(scope)] ??= {})
    c[name] = (c[name] ?? 0) + n
  }
  const repos = new Set([...(r.repos ?? []), ...[...r.prs, ...r.tickets].flatMap((x) => (x.repo ? [x.repo] : []))])
  const setup = r.setup?.length ?? 0
  const shipped = shippedToday(r.prs, r.tickets, r.now)
  for (const repo of [undefined, ...repos])
    for (const list of LISTS) {
      const scope = { repo, list }
      const here = <T extends { repo?: string }>(all: readonly T[]) => (repo ? all.filter((x) => x.repo === repo) : all)
      const prs = here(r.prs).filter((p) => inPrList(p, list)),
        tickets = !list || list === 'ticket' ? here(r.tickets) : []
      // the things this place lists: the Inbox's rows, or one list's
      const entries = entriesOf(prs, tickets),
        rows = unitsOf(entries),
        units = inList<Unit>(list === 'ticket' ? ticketUnits(entries) : rows)
      for (const g of GROUPS)
        add(HEADING_SIGNAL[g], scope, units.filter((u) => (list ? listHeading(u) : u.group) === g).length)
      const yours = units.filter(isYours).length
      if (!list) {
        add('setup', scope, setup)
        for (const k of AWAYS) add(AWAY_SIGNAL[k], scope, here(r.away?.[k] ?? []).length)
      }
      add('waiting-on-you', scope, yours + (list ? 0 : setup))
      add('moving', scope, units.length - yours)
      const soon = likelyNext(rows)
      if (soon) {
        const { key, ref, title, lead } = soon.item
        next[scopeKey(scope)] = { key, kind: soon.item.kind, id: lead.id, ref, title, why: soon.why }
      }
      const explained = new Set(prs.filter((p) => p.explain?.state === 'done').map((p) => p.id))
      add(
        'to-read',
        scope,
        inList(entries).filter((e) => e.kind === 'pr' && e.group === 'Needs you' && explained.has(e.id)).length,
      )
      add(
        'shipped-today',
        scope,
        here(shipped.prs).filter((p) => inPrList(p, list)).length +
          (!list || list === 'ticket' ? here(shipped.tickets).length : 0),
      )
    }

  // inside one stack each of its pull requests is a thing, put away or not (its own page lists them all); a stack with
  // none yet is its tickets
  const stacks = new Map<string, { prs: InboxPr[]; tickets: InboxTicket[] }>()
  const stackAt = (k: string) => stacks.get(k) ?? stacks.set(k, { prs: [], tickets: [] }).get(k)!
  for (const p of r.prs) if (p.stack?.length) stackAt(prStack(p)).prs.push(p)
  for (const t of r.tickets) if (t.stack) stackAt(ticketStack(t.stack.key)).tickets.push(t)
  for (const [stack, of] of stacks) {
    const all = entriesOf(of.prs, of.tickets)
    for (const g of GROUPS) add(HEADING_SIGNAL[g], { stack }, all.filter((e) => e.group === g).length)
    add('waiting-on-you', { stack }, all.filter(isYours).length)
  }

  // the review of one pull request, read here: what posting it would send
  for (const p of r.prs) {
    const f = p.mine ? undefined : p.crit?.findings
    if (!f) continue
    add('findings-to-post', { pr: p.id }, f.toPost)
    add('findings-blocking', { pr: p.id }, f.blocking)
    add('findings-dropped', { pr: p.id }, f.dropped)
  }

  // the agents: an agent is stuck by what the Inbox says of its work, as the Agents page reads it
  const owed = new Set(
    inList(entriesOf(r.prs, r.tickets))
      .filter((e) => e.rank !== 'other')
      .map((e) => e.key),
  )
  const repoOf = new Map(r.tickets.map((t) => [`ticket:${t.id}`, t.repo]))
  for (const run of agentsIn(r.runs)) {
    const work = workOf(run),
      at = agentSection(
        run,
        work.some((k) => owed.has(k)),
      )
    if (at === 'finished') continue
    const repo = run.repo ?? (run.kind === 'pr' ? run.id.split('#')[0] : repoOf.get(work[0]))
    for (const scope of repo ? [{}, { repo }] : [{}]) {
      add(AGENT_SIGNAL[at], scope)
      add('agents-now', scope)
    }
  }
  add('held', {}, r.routed.filter((m) => m.verdict === 'held').length)
  const unseen = countsOf(r.alerts ?? [])
  add('alerts', {}, unseen.needs)
  add('alerts-unseen', {}, unseen.other)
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
