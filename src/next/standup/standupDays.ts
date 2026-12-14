// The Standup view's pure parts: days (as YYYY-MM-DD in your own time zone), what the page says in words, how the rows
// are grouped, and what a copy holds. No React here, so the rules are tested alone.
import { asText, workdayBefore, type Blocker, type Did, type Next, type Notes } from '../../../server/standup.ts'

const at = (day: string) => new Date(`${day}T12:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const weekend = (day: string) => at(day).getUTCDay() % 6 === 0
/** Calendar days from `day` (n may be negative). */
export const addDays = (day: string, n: number) => { const d = at(day); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
/** The working day after a day (Monday, after a Friday). */
export const workdayAfter = (day: string) => { let d = addDays(day, 1); while (weekend(d)) d = addDays(d, 1); return d }
/** The day a step lands on: one working day back or forward, never past `today` (the standup being prepared). */
export const stepDay = (day: string, dir: -1 | 1, today: string) => {
  const to = dir < 0 ? workdayBefore(day) : workdayAfter(day)
  return to > today ? today : to
}
/** A day somebody picked (a Sunday in the calendar, a day to come) as the standup that covers it. */
export const snapDay = (day: string, today: string) => {
  if (day > today) return today
  const d = weekend(day) ? workdayAfter(day) : day
  return d > today ? today : d
}
/** Where a standup's counting starts: the working day before it. */
export const sinceDay = (day: string) => workdayBefore(day)
/** The instant a day ends, as its own local midnight after (what a past day's facts are cut at). */
export const endOf = (day: string) => { const [y, m, d] = addDays(day, 1).split('-').map(Number); return new Date(y, m - 1, d).toISOString() }

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const weekdayOf = (day: string) => WEEKDAY[at(day).getUTCDay()]
/** "Monday 14 Dec" */
export const dayWords = (day: string) => `${weekdayOf(day)} ${at(day).getUTCDate()} ${MONTH[at(day).getUTCMonth()]}`
/** "since Friday": the working day its facts count from. */
export const sinceWords = (day: string) => `since ${weekdayOf(sinceDay(day))}`

/** What a part of the page is called, and what it says when it holds nothing. */
export type Part = 'did' | 'blockers' | 'next'
export const PARTS: { id: Part; name: string; none: string; add: string }[] = [
  { id: 'did', name: 'Done', none: 'Nothing done yet', add: 'Add something you did…' },
  { id: 'blockers', name: 'Blocked', none: 'Nothing blocks you', add: 'Add a blocker…' },
  { id: 'next', name: 'Next', none: 'Nothing is waiting on you', add: 'Add a plan for today…' },
]

/** One line of a part: a ticket, what happened to it (or what comes next), the project it belongs to. */
export type Line = { id: string; title: string; what: string; project?: string; url?: string }
export type Group = { name?: string; lines: Line[] }
/** Lines under their project: the project with the most to say first, side quests (no project) last; the order inside is kept. */
export function groupLines(lines: Line[]): Group[] {
  const by = new Map<string, Group>()
  for (const l of lines) {
    const k = l.project ?? ''
    if (!by.has(k)) by.set(k, { name: l.project, lines: [] })
    by.get(k)!.lines.push(l)
  }
  return [...by.values()].sort((a, b) => Number(!a.name) - Number(!b.name) || b.lines.length - a.lines.length)
}
/** The lines in the order the page draws them (and j / k walk them): group by group. */
export const inOrder = (groups: Group[]) => groups.flatMap((g) => g.lines)

/** "2 to talk about", or nothing. */
export const pickedWords = (n: number) => (n > 0 ? `${n} to talk about` : '')

/** What a copy of only the picked lines holds: the three parts with just those tickets, and none of your own lines (they are not tickets). */
export function copyPicked(did: Did[], blockers: Blocker[], next: Next[], picked: Set<string>) {
  return asText(did.filter((x) => picked.has(x.id)), next.filter((x) => picked.has(x.id)), blockers.filter((x) => picked.has(x.id)))
}
/** The whole page as Markdown: every part and your own lines. */
export const copyAll = (did: Did[], blockers: Blocker[], next: Next[], notes: Notes) => asText(did, next, blockers, notes)
