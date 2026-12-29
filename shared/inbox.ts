// What the Inbox holds, and what every count of it means, said once: every open piece of work, each under the heading
// of its state (workState.ts), what needs you first. The server counts these (server/signals.ts) and the page lists
// them (src/next/inbox/), so the rows under a heading and the number beside it are one set. Pure (inbox.test.ts).
//   entriesOf   one line for each pull request and ticket
//   unitsOf     the rows: a stack is one, under its most pressing pull request, so a count counts pieces of work
import type { FindingCounts } from './findings.ts'
import { phaseDoing } from '../src/phases.ts'
import {
  groupOfState,
  GROUPS,
  mostPressing,
  orderOf,
  sayStanding,
  stateOfPr,
  stateOfTicket,
  tallyOf,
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
  dismissed?: unknown
  aside?: boolean
  snoozed?: { until?: string }
  pinned?: boolean
  stack?: { number: number }[]
  ci?: { failing?: string[] } | null
  reviewers?: string[]
  author?: { login: string }
  additions?: number
  deletions?: number
  closedAt?: string
  explain?: { state?: string }
  crit?: { findings?: FindingCounts } | null // the review of it, read here: what posting it would send
}
export type InboxTicket = Omit<TicketFacts, 'run'> & {
  id: string
  title: string
  updatedAt: string
  repo?: string
  aside?: boolean
  snoozed?: { until?: string }
  dimmed?: boolean
  pinned?: boolean
  stack?: { key: string }
  closed?: boolean
  doneAt?: string
  stateType?: string
  prs: { repo: string; number: number }[]
  run?: { state?: string; phase?: string; phases?: Record<string, string> }
  lastComment?: { at: string }
}

// (cut: by a restart that could not go on with it, store.ts pickUp)
const BROKE = new Set(['failed', 'interrupted'])
/** A ticket's own group, from the facts: an agent has it, its last run failed and nothing moved since, or its bucket. */
export const ticketGroupOf = (t: TicketFacts): string =>
  t.busy
    ? 'running'
    : !t.queued &&
        BROKE.has(t.run?.state ?? '') &&
        !(t.bucket === 'shipped' && t.pr?.merged) && // (its work is in, whatever the last run did)
        ['in-progress', 'stalled', 'todo', 'triage', 'backlog', 'tend', 'shipped'].includes(t.bucket)
      ? 'failed'
      : t.bucket

/** The rule a ticket's group comes from; a test may give its own. */
export type Rules = { ticketGroup: (t: InboxTicket) => string }
const RULES: Rules = { ticketGroup: ticketGroupOf }

/** Out of the list for now: set aside until you bring it back, or snoozed (`until`: a time; none: until it changes). */
export type Away = { how: 'aside' } | { how: 'snoozed'; until?: string; dim?: true }

export type Entry = {
  key: string // pr:<id> or ticket:<id>: a PR and a ticket can never share one
  kind: 'pr' | 'ticket'
  id: string // what the address names: owner/repo#12, AC-1
  ref: string // the same, short: #12, AC-1
  repo?: string
  title: string
  state: Standing // where it stands: its mark, its colour, its word
  why: string // the same in words, with what belongs beside it ("Threads to answer · 3")
  group: GroupName
  rank: 'asks' | 'failed' | 'other' // what the Agents page joins a run by: its question, its failed run
  at: string // since when (ISO)
  detail: string // what is worth knowing before it is opened: "2 fixes · 3 replies", "4 threads", "unit, e2e"
  away?: Away
  stack?: { key: string; of: number } // the stack it is in, by its bottom pull request
  run?: string // a ticket: the tickets it ships with, as one stack (only the list of tickets shows them as one)
  pinned?: boolean // you bookmarked it: the lists keep it on top
}
/** A row: an entry, or a stack shown by the entry whose move it is (`key`, `kind` and the members say it is one). */
export type Item = Omit<Entry, 'kind' | 'stack' | 'run'> & {
  kind: 'pr' | 'ticket' | 'stack' | 'setup' // setup: of Concierge itself (setup.ts setupRows)
  from: string // where it lives and the detail: "app · 2 fixes · 3 replies"
  open: string // what opening it opens: its own page, or the stack's
  lead: { key: string; kind: Entry['kind'] | 'setup'; id: string } // whose state, title and action the row has
  members: string[] // the entries' keys, bottom first (one, but for a stack)
  puts: string[] // every key it may have been put away by: its own, its stack's, its members'
}

/** The groups that are your move, open in the list; the others are one line each until pressed. */
export const YOURS: readonly GroupName[] = ['Ready to publish', 'Needs you', 'Failing']
export const isYours = (i: { group: GroupName }) => YOURS.includes(i.group)

const short = (repo: string) => repo.split('/')[1] ?? repo
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const dots = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ')

/** What an agent that went silent did last. */
const lastDid = (did?: string) => (did ? `last: ${did.length > 60 ? `${did.slice(0, 59)}…` : did}` : '')

/** What is held for Publish, in words: "2 fixes · 3 replies". */
export const heldSays = (h?: { fixes: number; replies: number }) =>
  dots([!!h?.fixes && n(h.fixes, 'fix', 'fixes'), !!h?.replies && n(h.replies, 'reply', 'replies')])

function prDetail(p: InboxPr, { state, note }: Standing): string {
  const threads = p.awaiting ? n(p.awaiting, 'thread') : undefined
  switch (state) {
    case 'publish':
      return heldSays(p.held)
    case 'silent':
      return lastDid(p.silent?.did)
    case 'threads':
      return threads ?? note ?? ''
    case 'ci': {
      const red = p.ci?.failing ?? []
      return dots([
        red.length > 2 ? `${red.slice(0, 2).join(', ')} and ${red.length - 2} more` : red.join(', '),
        threads,
      ])
    }
    case 'reviewers':
      return p.reviewers?.join(', ') ?? ''
    case 'toreview':
      return dots([p.author?.login, `+${p.additions ?? 0} −${p.deletions ?? 0}`])
    default:
      return note ?? ''
  }
}

/** Where a ticket stands, with what the agent was at when it failed, or is at now. The Inbox and Work say the same. */
export function ticketStanding(
  t: InboxTicket,
  rules: Rules = RULES,
  doing: (phase?: string) => string = phaseDoing,
): Standing {
  const at = stateOfTicket(t, rules.ticketGroup(t))
  const phase = t.run?.phases?.[t.id] ?? t.run?.phase
  if (at.state === 'working' && phase) return { ...at, note: doing(phase).toLowerCase() }
  if ((at.state === 'failed' || at.state === 'cut') && t.run?.phase && t.run.phase !== 'done')
    return { ...at, note: `while ${doing(t.run.phase).toLowerCase()}` }
  return at
}

const rankOf = (s: Standing): Entry['rank'] =>
  s.state === 'asks' ? 'asks' : s.state === 'failed' || s.state === 'cut' ? 'failed' : 'other'
// a ticket that only says what its pull request says: its row is the pull request's
const BY_ITS_PR = new Set(['threads', 'ci', 'reviewers', 'clear', 'stopped'])

/** One entry for each open pull request and ticket that is under a heading. A ticket not begun is Work's to list, and a
 *  ticket whose pull request is listed is that pull request's row, unless its own run asks, failed or is at work. */
export function entriesOf(prs: readonly InboxPr[], tickets: readonly InboxTicket[], rules: Rules = RULES): Entry[] {
  const out: Entry[] = []
  const listed = new Set<string>()
  for (const p of prs) {
    if (p.closed || p.dismissed) continue
    const state = stateOfPr(p),
      group = groupOfState(state.state)
    if (!group) continue
    listed.add(p.id)
    out.push({
      key: `pr:${p.id}`,
      kind: 'pr',
      id: p.id,
      ref: `#${p.number}`,
      repo: p.repo,
      title: p.title,
      state,
      why: sayStanding(state),
      group,
      rank: rankOf(state),
      at: p.silent?.since ?? p.updatedAt,
      detail: prDetail(p, state),
      ...(p.aside
        ? { away: { how: 'aside' } }
        : p.snoozed && { away: { how: 'snoozed', ...(p.snoozed.until && { until: p.snoozed.until }) } }),
      ...(p.stack && p.stack.length > 1 && { stack: { key: `${p.repo}#${p.stack[0].number}`, of: p.stack.length } }),
      ...(p.pinned && { pinned: true }),
    })
  }
  for (const t of tickets) {
    const state = ticketStanding(t, rules),
      group = groupOfState(state.state)
    if (!group || (BY_ITS_PR.has(state.state) && t.prs.some((p) => listed.has(`${p.repo}#${p.number}`)))) continue
    out.push({
      key: `ticket:${t.id}`,
      kind: 'ticket',
      id: t.id,
      ref: t.id,
      ...(t.repo && { repo: t.repo }),
      title: t.title,
      state,
      why: sayStanding(state),
      group,
      rank: rankOf(state),
      at: t.silent?.since ?? (t.lastComment && state.state === 'asks' ? t.lastComment.at : t.updatedAt),
      detail: t.silent
        ? lastDid(t.silent.did)
        : state.state === 'threads' && t.pr?.openThreads
          ? n(t.pr.openThreads, 'thread')
          : (state.note ?? ''),
      ...(t.aside
        ? { away: { how: 'aside' } }
        : t.snoozed
          ? { away: { how: 'snoozed', ...(t.snoozed.until && { until: t.snoozed.until }) } }
          : t.dimmed && { away: { how: 'snoozed', dim: true } }),
      ...(t.stack && { run: t.stack.key }),
      ...(t.pinned && { pinned: true }),
    })
  }
  return out
}

/** What presses most first: the table's order, then the newest. */
export const byPress = (a: Pick<Item, 'state' | 'at' | 'key'>, b: Pick<Item, 'state' | 'at' | 'key'>) =>
  orderOf(a.state.state) - orderOf(b.state.state) || b.at.localeCompare(a.at) || a.key.localeCompare(b.key)

/** The rows, in the table's order, the newest first within a state. */
export function unitsOf(entries: readonly Entry[]): Item[] {
  const units = new Map<string, Entry[]>()
  for (const e of entries) {
    // (part of a stack put away: what is left of it is a row of its own, and so is what is away)
    const k = e.stack ? `${e.away?.how ?? ''}|${e.stack.key}` : e.key
    units.set(k, [...(units.get(k) ?? []), e])
  }
  const number = (e: Entry) => Number(e.id.split('#')[1])
  return [...units.values()]
    .map((all): Item => {
      const us = all.length > 1 ? all.toSorted((a, b) => number(a) - number(b)) : all
      const top = mostPressing(us.map((e) => e.state.state))
      const { stack, run: _run, ...lead } = us.find((e) => e.state.state === top)!
      const own = { key: lead.key, kind: lead.kind, id: lead.id }
      if (us.length === 1)
        return {
          ...lead,
          from: dots([lead.repo && short(lead.repo), lead.detail]),
          open: lead.id,
          lead: own,
          members: [lead.key],
          puts: [lead.key, ...(stack ? [`stack:${stack.key}`] : [])],
        }
      return {
        ...lead,
        ...(us.some((e) => e.pinned) && { pinned: true }),
        key: `stack:${stack!.key}`,
        kind: 'stack',
        from: dots([
          lead.repo && short(lead.repo),
          `stack of ${stack!.of}`,
          ...tallyOf(us.map((e) => e.state.state)).filter((_, i, t) => t.length > 1 && i < 2),
        ]),
        open: `stack:${us[0].id}`,
        lead: own,
        members: us.map((e) => e.key),
        puts: [`stack:${stack!.key}`, ...us.map((e) => e.key)],
      }
    })
    .sort(byPress)
}

/** What is in the list, by its heading; what is set aside or snoozed is out of it. */
export const inList = <T extends { away?: Away }>(items: readonly T[]) => items.filter((i) => !i.away)

/**
 * The heading a list of pull requests or of tickets puts a thing under; none: you put it away. Bookmarked ones are
 * under a heading of their own, on top, unless what they say can't wait there: a question, a failed run.
 */
export const BOOKMARKED = 'Bookmarked'
export type Unit = Pick<Item, 'away' | 'pinned' | 'rank' | 'group'>
export const listHeading = (i: Unit) => (i.away ? undefined : i.pinned && i.rank === 'other' ? BOOKMARKED : i.group)
/** The things a list of tickets holds: the ones that ship together are one, as a stack of pull requests is. */
export function ticketUnits(entries: readonly Entry[]): Entry[] {
  const runs = new Map<string, Entry[]>()
  for (const e of entries) {
    const k = e.run ? `${e.away?.how ?? ''}|${e.run}` : e.key
    runs.set(k, [...(runs.get(k) ?? []), e])
  }
  return [...runs.values()].map((us) => ({
    ...us.toSorted(byPress)[0],
    ...(us.some((e) => e.pinned) && { pinned: true }),
  }))
}

/** The group's items under each closed heading, in the headings' order; a heading with none has no line. */
export const closedGroups = (items: Item[]): { group: GroupName; items: Item[] }[] =>
  GROUPS.filter((g) => !YOURS.includes(g))
    .map((group) => ({ group, items: inList(items).filter((i) => i.group === group) }))
    .filter((g) => g.items.length)

// which of the work in hand ends first: what is being sent, then a check that runs by itself, then an agent (the one
// at it the longest), then what waits its turn
const SOONEST = ['publishing', 'waiting', 'working', 'replanning', 'queued']
/** What will likely be yours next, and why: "#212: waiting for CI". */
export function likelyNext(items: Item[]): { item: Item; why: string } | undefined {
  const at = (i: Item) => SOONEST.indexOf(i.state.state)
  const item = inList(items)
    .filter((i) => i.group === 'Working')
    .sort((a, b) => at(a) - at(b) || a.at.localeCompare(b.at))[0]
  if (!item) return undefined
  const { state, what } = item.state
  const why =
    state === 'publishing'
      ? 'it is being published'
      : state === 'waiting'
        ? what === 'CI'
          ? 'CI is running'
          : `it waits for ${what ?? 'a check'}`
        : state === 'queued'
          ? 'it is queued'
          : 'an agent is on it'
  return { item, why }
}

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
