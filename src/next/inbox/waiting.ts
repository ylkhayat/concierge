// The Inbox: every open piece of work, each under the heading of its state (shared/workState.ts), what needs you first.
// Pure, so it is tested on its own (waiting.test.ts); a ticket's group in Ship comes in as `rules`, as it does for the
// desk (desk.ts), so this file and the old lists can never disagree on it.
//   entriesOf   one line for each pull request and ticket
//   unitsOf     the rows: a stack is one, under its most pressing pull request, so a count counts pieces of work
// The number of rows in the open groups is the one count the rail's badge, the tab's title and the heading show.
import { formatDistanceStrict } from 'date-fns'
import type { PrView, TicketView } from '../../../server/index.ts'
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
  type Standing,
} from '../../../shared/workState.ts'
import { phaseDoing } from '../../phases.ts'

export type Rules = { ticketGroup: (t: TicketView) => string }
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
}
/** A row: an entry, or a stack shown by the entry whose move it is (`key`, `kind` and the members say it is one). */
export type Item = Omit<Entry, 'kind' | 'stack'> & {
  kind: 'pr' | 'ticket' | 'stack'
  from: string // where it lives and the detail: "app · 2 fixes · 3 replies"
  open: string // what opening it opens: its own page, or the stack's
  lead: Pick<Entry, 'key' | 'kind' | 'id'> // whose state, title and action the row has
  members: string[] // the entries' keys, bottom first (one, but for a stack)
  puts: string[] // every key it may have been put away by: its own, its stack's, its members'
}

/** The groups that are your move, open in the list; the others are one line each until pressed. */
export const YOURS: readonly GroupName[] = ['Ready to publish', 'Needs you', 'Failing']
export const isYours = (i: { group: GroupName }) => YOURS.includes(i.group)

const short = (repo: string) => repo.split('/')[1] ?? repo
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
const dots = (parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ')

/** What is held for Publish, in words: "2 fixes · 3 replies". */
export const heldSays = (h?: { fixes: number; replies: number }) =>
  dots([!!h?.fixes && n(h.fixes, 'fix', 'fixes'), !!h?.replies && n(h.replies, 'reply', 'replies')])

function prDetail(p: PrView, { state, note }: Standing): string {
  const threads = p.awaiting ? n(p.awaiting, 'thread') : undefined
  switch (state) {
    case 'publish':
      return heldSays(p.held)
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
export function ticketStanding(t: TicketView, rules: Rules, doing: (phase?: string) => string = phaseDoing): Standing {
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
export function entriesOf(prs: PrView[], tickets: TicketView[], rules: Rules): Entry[] {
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
      at: p.updatedAt,
      detail: prDetail(p, state),
      ...(p.aside
        ? { away: { how: 'aside' } }
        : p.snoozed && { away: { how: 'snoozed', ...(p.snoozed.until && { until: p.snoozed.until }) } }),
      ...(p.stack && p.stack.length > 1 && { stack: { key: `${p.repo}#${p.stack[0].number}`, of: p.stack.length } }),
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
      at: t.lastComment && state.state === 'asks' ? t.lastComment.at : t.updatedAt,
      detail: state.state === 'threads' && t.pr?.openThreads ? n(t.pr.openThreads, 'thread') : (state.note ?? ''),
      ...(t.aside
        ? { away: { how: 'aside' } }
        : t.snoozed
          ? { away: { how: 'snoozed', ...(t.snoozed.until && { until: t.snoozed.until }) } }
          : t.dimmed && { away: { how: 'snoozed', dim: true } }),
    })
  }
  return out
}

/** What presses most first: the table's order, then the newest. */
export const byPress = (a: Pick<Item, 'state' | 'at' | 'key'>, b: Pick<Item, 'state' | 'at' | 'key'>) =>
  orderOf(a.state.state) - orderOf(b.state.state) || b.at.localeCompare(a.at) || a.key.localeCompare(b.key)

/** The rows, in the table's order, the newest first within a state. */
export function unitsOf(entries: Entry[]): Item[] {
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
      const { stack, ...lead } = us.find((e) => e.state.state === top)!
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
export const inList = (items: Item[]) => items.filter((i) => !i.away)
/** How many need you: the rows of the open groups. */
export const needsOf = (items?: Item[]) => (items ? inList(items).filter(isYours).length : 0)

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

const oldest = (items: Item[]) => items.toSorted((a, b) => a.at.localeCompare(b.at))[0]
/** The words at the end of a closed heading: what comes of it next. Nothing where nothing is worth saying. */
export function hintOf(group: GroupName, items: Item[], now: number): string {
  if (group === 'Working') {
    const next = likelyNext(items)
    return next ? `next is likely ${next.item.ref}: ${next.why}` : ''
  }
  if (group === 'With reviewers') {
    const o = oldest(items)
    return o ? `the oldest for ${formatDistanceStrict(new Date(o.at), now)}: ${o.ref}` : ''
  }
  const approved = items.filter((i) => i.state.state === 'approved').length
  return approved ? `${approved} approved, to merge on GitHub` : ''
}

/** "4 need you · 26 are moving without you". What is nothing is not counted: the empty Inbox says that itself. */
export function sumOf(items: Item[]): string {
  const need = needsOf(items),
    rest = inList(items).length - need
  return dots([
    !!need && `${need} ${need === 1 ? 'needs' : 'need'} you`,
    !!rest && `${rest} ${rest === 1 ? 'is' : 'are'} moving without you`,
  ])
}
/** What the empty Inbox says is going on: who is at work and what comes next, from the facts. `agents`: how many are
 *  working, by the count the page's foot reads too, so the two never disagree. */
export function calmOf(items: Item[], now: number, agents = 0): string {
  const by = (g: GroupName) => inList(items).filter((i) => i.group === g)
  const out = by('With reviewers'),
    next = likelyNext(items)
  const first = agents ? `${agents} ${agents === 1 ? 'agent is' : 'agents are'} working. ` : ''
  if (next) return `${first}The next is likely ${next.item.ref}: ${next.why}.`
  if (out.length)
    return `${out.length} ${out.length === 1 ? 'is' : 'are'} with reviewers, ${hintOf('With reviewers', out, now)}.`
  return first ? `${first}No review is out.` : 'No agent is working and no review is out.'
}
/** "Set aside 2 · Snoozed 1", for the foot of the list; empty when nothing is away. */
export const awaySays = (items: Item[]) => {
  const k = (how: Away['how']) => items.filter((i) => i.away?.how === how).length
  return dots([!!k('aside') && `Set aside ${k('aside')}`, !!k('snoozed') && `Snoozed ${k('snoozed')}`])
}
