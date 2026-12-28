// What Work lists, as rows of the Inbox's own shape: the sections and the order are the old lists' (grouped() in
// PrList.tsx, groupedTickets() in ExecList.tsx, imported, not copied); this file gives each row its
// state, in the table's words (shared/workState.ts). Pure and given its rules (as waiting.ts is), so it is tested on its own (workRows.test.ts).
import type { PrView, TicketView } from '../../../server/index.ts'
import {
  groupOfState,
  GROUPS,
  mostPressing,
  sayStanding,
  stateOfPr,
  wordOf,
  type AnyState,
  type Standing,
} from '../../../shared/workState.ts'
import { phaseDoing } from '../../phases.ts'
import type { Line } from '../inbox/Rows.tsx'
import { BOOKMARKED, ticketStanding, type Rules } from '../inbox/waiting.ts'

export type Rows = { title: string; rows: Line[] }[]

const short = (repo: string) => repo.split('/')[1] ?? repo
type Said = { state: Standing; why: string; quiet?: boolean }
// over, or nothing left to do on it: the same row, quieter
const QUIET = new Set<AnyState>(['merged', 'closed', 'done', 'seen', 'clear', 'handed', 'later'])
const said = (state: Standing): Said => ({
  state,
  why: sayStanding(state),
  ...(QUIET.has(state.state) && { quiet: true }),
})

/** Where a pull request stands, in the table's words: the Inbox says the same (waiting.ts). */
export const prWhy = (p: PrView): Said => said(stateOfPr(p))

/** Where a ticket stands: the Inbox's words for what is in it, and while an agent works, the phase it is in. */
export function ticketWhy(t: TicketView, rules?: Rules, doing: (phase?: string) => string = phaseDoing): Said {
  const at = ticketStanding(t, rules, doing)
  // Linear's own word where it says more than "Done"
  if (at.state === 'done' && t.state && t.state.toLowerCase() !== wordOf(at).toLowerCase())
    return said({ ...at, note: t.state })
  return said(at)
}

/** What the agent asks and what failed is under its own heading though you bookmarked it: moved into the first such section, made in the headings' order if there is none. */
function pulled(sections: Rows, owed: Map<string, string>): Rows {
  let out = sections
  for (const title of new Set(owed.values())) {
    const away = (r: Line, s: string) => owed.get(r.key) === title && s !== title
    const moved = out.flatMap((s) => s.rows.filter((r) => away(r, s.title)))
    if (!moved.length) continue
    out = out.map((s) => ({ ...s, rows: s.rows.filter((r) => !away(r, s.title)) }))
    if (out.some((s) => s.title === title))
      out = out.map((s) => (s.title === title ? { ...s, rows: [...s.rows, ...moved] } : s))
    else {
      const rank = (t: string) => (GROUPS as readonly string[]).indexOf(t)
      const at = out.findIndex(
        (s) => (rank(s.title) < 0 && s.title !== BOOKMARKED) || rank(s.title) > rank(title), // (Bookmarked stays on top)
      )
      out = out.toSpliced(at < 0 ? out.length : at, 0, { title, rows: moved })
    }
  }
  return out.filter((s) => s.rows.length)
}
/** The heading a question or a failed run is put under, unless you put it away. */
const headingOwed = ({ state: { state }, away }: { state: Standing; away?: boolean }) =>
  !away && (state === 'asks' || state === 'failed' || state === 'cut') ? groupOfState(state) : undefined

/** Sections of rows from the lists' own sections: what each says is `line`, and where it must stand instead `owes`. */
function rowsOf<T>(
  sections: { title: string; units: T[][] }[],
  line: (x: T) => Omit<Line, 'section' | 'stack'>,
  stand: (x: T) => { state: Standing; away?: boolean },
): Rows {
  const owed = new Map<string, string>()
  const rows = sections.map((s) => ({
    title: s.title,
    rows: s.units.flatMap((u) => {
      // (a stack stays whole, where its most pressing one stands: one thing under one heading, as in the Inbox)
      const at = u.map(stand),
        top = mostPressing(at.map((x) => x.state.state)),
        own = headingOwed(at.find((x) => x.state.state === top)!)
      return u.map((x, i): Line => {
        const l = line(x)
        if (own) owed.set(l.key, own)
        return { ...l, ...(u.length > 1 && { stack: { n: i + 1, of: u.length } }), section: own ?? s.title }
      })
    }),
  }))
  return pulled(
    rows.filter((s) => s.rows.length),
    owed,
  )
}

/** The sections of one tab's pull requests, in the list's order, with no empty section. */
export const prRows = (sections: { group: { title: string }; units: PrView[][] }[]): Rows =>
  rowsOf(
    sections.map((s) => ({ title: s.group.title, units: s.units })),
    (p) => ({
      key: `pr:${p.id}`,
      kind: 'pr',
      id: p.id,
      title: p.title,
      at: p.updatedAt,
      ref: `${short(p.repo)}#${p.number}`,
      ...prWhy(p),
    }),
    (p) => ({ state: stateOfPr(p), away: p.aside || !!p.snoozed }),
  )

/** The same for tickets. */
export const ticketRows = (sections: { tier: { title: string }; units: TicketView[][] }[], rules?: Rules): Rows =>
  rowsOf(
    sections.map((s) => ({ title: s.tier.title, units: s.units })),
    (t) => ({
      key: `ticket:${t.id}`,
      kind: 'ticket',
      id: t.id,
      title: t.title,
      at: t.updatedAt,
      ref: t.id,
      ...ticketWhy(t, rules),
    }),
    (t) => ({ state: ticketStanding(t, rules), away: t.aside || t.dimmed || !!t.snoozed }),
  )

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
/**
 * The number beside a heading: the things under it, a stack as one. A stack sits under the heading of its most pressing
 * pull request, so counting its rows said "Ready to publish 6" for one pull request and a stack with one ready in it.
 */
export const unitCount = (rows: readonly Pick<Line, 'stack'>[]) =>
  rows.reduce((n, r, i) => n + (r.stack && i > 0 && rows[i - 1].stack && rows[i - 1].stack!.n < r.stack.n ? 0 : 1), 0)
