// What Work lists, as rows of the Inbox's own shape: the sections and the order are the old lists' (grouped() in
// PrList.tsx, groupedTickets() in ExecList.tsx, imported, not copied); this file says each row in words and gives its
// dot a colour. Pure and given its rules (as waiting.ts is), so it is tested on its own (workRows.test.ts).
import type { PrView, TicketView } from '../../../server/index.ts'
import { phaseDoing } from '../../phases.ts'
import type { Line } from '../inbox/Rows.tsx'
import { prRow, ticketRow, type Rules, type Tone } from '../inbox/waiting.ts'

export type Rows = { title: string; rows: Line[] }[]

const short = (repo: string) => repo.split('/')[1] ?? repo
const busy = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'

/** Where a pull request stands, in words, with the colour of its dot. What waits on you says what the Inbox says. */
export function prWhy(p: PrView, rules: Rules): { why: string; tone: Tone; quiet?: boolean } {
  const r = prRow(p, rules)
  // red CI or a conflict is the section it sits in (Mine): said first, unless the agent asks or a run failed
  const red = !!p.mine && !p.closed && (p.status === 'ci-failed' || p.status === 'conflict')
  if (r && !(red && r.rank !== 'asks' && r.rank !== 'failed')) return r
  if (p.closed) return { why: p.merged ? 'Merged' : 'Closed', tone: 'idle', quiet: true }
  if (busy(p))
    return {
      why:
        p.status === 'posting'
          ? 'An agent is posting its review'
          : p.status === 'queued'
            ? 'Queued for an agent'
            : 'An agent is reading it',
      tone: 'run',
    }
  switch (p.status) {
    case 'conflict':
      return { why: 'Needs a rebase', tone: 'wait' }
    case 'ci-failed': {
      const k = p.awaiting || p.unresolved || 0
      return { why: `CI is red${k ? ` · ${k} review ${k === 1 ? 'thread' : 'threads'} to answer` : ''}`, tone: 'fail' }
    }
    case 'approved':
      return { why: 'Approved: yours to merge', tone: 'ok' }
    case 'answered':
      return { why: 'Waits on its reviewers', tone: 'idle' }
    case 'clear':
      return { why: 'All clear', tone: 'ok', quiet: true }
    case 'reviewed':
      return { why: 'You reviewed it', tone: 'idle', quiet: true }
    case 'no-checkout':
      return { why: 'Not on this machine yet', tone: 'idle' }
    case 'ready':
    case 'in-review':
      return { why: p.status === 'ready' ? 'Ready for you' : 'Partway through', tone: 'wait' }
    default:
      return { why: p.mine ? 'New feedback to read' : 'Not started', tone: 'idle' }
  }
}

/** What each of Mine's sections is for: the pull request statuses that sit under it on their own, and what it says first.
 *  A row whose own state is another (it rides along in its stack) says so, then its own words. */
const MINE: Record<string, { statuses: PrView['status'][]; lead: string }> = {
  'CI failing': { statuses: ['ci-failed'], lead: 'CI is red' },
  'Needs a rebase': { statuses: ['conflict'], lead: 'Needs a rebase' },
  'Approved · ready to merge': { statuses: ['approved'], lead: 'Approved' },
}

/** `prWhy`, under the heading the row sits in: the why-line states the reason it is in that section first, and its other
 *  reasons after a dot (never a line that contradicts the heading over it). */
export function prWhyIn(p: PrView, rules: Rules, section?: string): { why: string; tone: Tone; quiet?: boolean } {
  const base = prWhy(p, rules),
    s = section ? MINE[section] : undefined
  if (!s || !p.mine) return base
  if (!s.statuses.includes(p.status)) return base // it rides along in its stack: its own words, not the heading's reason
  if (base.why.startsWith(s.lead)) return base
  return { ...base, why: `${s.lead} · ${base.why}`, tone: base.tone === 'idle' ? 'wait' : base.tone }
}

/** Where a ticket stands, in words, with the colour of its dot. */
export function ticketWhy(
  t: TicketView,
  rules: Rules,
  doing: (phase?: string) => string = phaseDoing,
): { why: string; tone: Tone; quiet?: boolean } {
  const r = ticketRow(t, rules)
  if (r) return r
  const phase = t.busy ? (t.run?.phases?.[t.id] ?? t.run?.phase) : undefined
  if (t.busy) return { why: phase ? doing(phase) : 'An agent is on it', tone: 'run' }
  if (t.queued) return { why: `Queued: ${t.queued.why}`, tone: 'run' }
  if (t.bucket === 'closed') return { why: t.state || 'Done', tone: 'idle', quiet: true }
  const g = rules.ticketGroup(t)
  if (g === 'stalled') return { why: 'Gone quiet', tone: 'wait' }
  if (g === 'shipped')
    return t.pr?.ci === 'failure'
      ? { why: 'CI is red on its PR', tone: 'fail' }
      : { why: 'Its PR is open and green', tone: 'ok', quiet: true }
  if (g === 'handed') return { why: 'Handed over', tone: 'idle', quiet: true }
  if (g === 'todo') return { why: 'Ready to start', tone: 'idle' }
  if (g === 'triage' || g === 'backlog') return { why: 'Not planned yet', tone: 'idle', quiet: true }
  return { why: t.state || 'In progress', tone: 'idle' }
}

/** What the Inbox files under "Needs you" (the agent asks, a run failed) is under that heading here too, wherever the old
 *  list sat it (Not started, Mine's sections, Bookmarked): moved into the first such section, made first if there is none. */
function pulled(sections: Rows, owed: Set<string>, title: string): Rows {
  const moved = sections.flatMap((s) => (s.title === title ? [] : s.rows.filter((r) => owed.has(r.key))))
  if (!moved.length) return sections
  const rows = moved
  const first = sections.findIndex((s) => s.title === title)
  const out = sections.map((s) => (s.title === title ? s : { ...s, rows: s.rows.filter((r) => !owed.has(r.key)) }))
  if (first < 0) out.unshift({ title, rows })
  else out[first] = { ...out[first], rows: [...out[first].rows, ...rows] }
  return out.filter((s) => s.rows.length)
}
const asked = (r?: { rank: string }) => r?.rank === 'asks' || r?.rank === 'failed'

/** The sections of one tab's pull requests, in the list's order, with no empty section. */
export function prRows(sections: { group: { title: string }; units: PrView[][] }[], rules: Rules): Rows {
  const owed = new Set(
    sections
      .flatMap((s) => s.units.flat())
      .filter((p) => asked(prRow(p, rules)))
      .map((p) => `pr:${p.id}`),
  )
  const at = (key: string, title: string) => (owed.has(key) ? 'Needs you' : title) // the heading a row will be under
  return pulled(
    sections
      .map((s) => ({
        title: s.group.title,
        rows: s.units.flatMap((u) =>
          u.map((p, i): Line => ({
            ...(u.length > 1 && { stack: { n: i + 1, of: u.length } }),
            key: `pr:${p.id}`,
            kind: 'pr',
            id: p.id,
            title: p.title,
            at: p.updatedAt,
            ref: `${short(p.repo)}#${p.number}`,
            section: at(`pr:${p.id}`, s.group.title),
            ...prWhyIn(p, rules, at(`pr:${p.id}`, s.group.title)),
          })),
        ),
      }))
      .filter((s) => s.rows.length),
    owed,
    'Needs you',
  )
}

/** The same for tickets (under their heading for it, "Waiting on you"). */
export function ticketRows(sections: { tier: { title: string }; units: TicketView[][] }[], rules: Rules): Rows {
  const owed = new Set(
    sections
      .flatMap((s) => s.units.flat())
      .filter((t) => asked(ticketRow(t, rules)))
      .map((t) => `ticket:${t.id}`),
  )
  const at = (key: string, title: string) => (owed.has(key) ? 'Waiting on you' : title)
  return pulled(
    sections
      .map((s) => ({
        title: s.tier.title,
        rows: s.units.flatMap((u) =>
          u.map((t, i): Line => ({
            ...(u.length > 1 && { stack: { n: i + 1, of: u.length } }),
            key: `ticket:${t.id}`,
            kind: 'ticket',
            id: t.id,
            title: t.title,
            at: t.updatedAt,
            ref: t.id,
            section: at(`ticket:${t.id}`, s.tier.title),
            ...ticketWhy(t, rules),
          })),
        ),
      }))
      .filter((s) => s.rows.length),
    owed,
    'Waiting on you',
  )
}

/** Rows in sections, from a flat list that carries its section (what the held list gives back): consecutive rows of one
 *  section under one heading, in the order shown. */
export function sectionsOf<T extends { section?: string }>(rows: T[]): { title: string; rows: T[] }[] {
  const out: { title: string; rows: T[] }[] = []
  for (const r of rows) {
    const last = out[out.length - 1]
    if (last && last.title === (r.section ?? '')) last.rows.push(r)
    else out.push({ title: r.section ?? '', rows: [r] })
  }
  return out
}

/** How many rows a list holds: the one number its tab, its headings and its rows all agree on. */
export const rowCount = (sections: Rows) => sections.reduce((n, s) => n + s.rows.length, 0)
