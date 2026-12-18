// The Standup view's pure parts: days (as YYYY-MM-DD in your own time zone), what the page says in words, how the rows
// are grouped, and what a copy holds. No React here, so the rules are tested alone.
import { asText, workdayBefore, type Blocker, type Did, type Next, type Notes } from '../../../server/standup.ts'

const at = (day: string) => new Date(`${day}T12:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const weekend = (day: string) => at(day).getUTCDay() % 6 === 0
/** Calendar days from `day` (n may be negative). */
export const addDays = (day: string, n: number) => {
  const d = at(day)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
/** The working day after a day (Monday, after a Friday). */
export const workdayAfter = (day: string) => {
  let d = addDays(day, 1)
  while (weekend(d)) d = addDays(d, 1)
  return d
}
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
export const endOf = (day: string) => {
  const [y, m, d] = addDays(day, 1).split('-').map(Number)
  return new Date(y, m - 1, d).toISOString()
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const weekdayOf = (day: string) => WEEKDAY[at(day).getUTCDay()]
/** "Monday 14 Dec" */
export const dayWords = (day: string) => `${weekdayOf(day)} ${at(day).getUTCDate()} ${MONTH[at(day).getUTCMonth()]}`
/** "Mon 14 Dec": the short form, for the day control. */
export const dayShort = (day: string) =>
  `${weekdayOf(day).slice(0, 3)} ${at(day).getUTCDate()} ${MONTH[at(day).getUTCMonth()]}`
/** "since Friday": the working day its facts count from. */
export const sinceWords = (day: string) => `since ${weekdayOf(sinceDay(day))}`

/** The first column's title: the span it counts: "Yesterday" for one working day back (and one calendar day), else "Since Friday". */
export const spanTitle = (day: string) =>
  sinceDay(day) === addDays(day, -1) ? 'Yesterday' : sinceWords(day).replace(/^s/, 'S')
/** The last column's title: "Today", or the weekday of a day that has passed. */
export const planTitle = (day: string, today: string) => (day === today ? 'Today' : weekdayOf(day))

/** The three columns of the board: what they are called, what an empty one says, and the placeholder of its add field. */
export type Part = 'did' | 'blockers' | 'next'
export const PARTS: { id: Part; none: string; add: string }[] = [
  { id: 'did', none: 'Nothing', add: 'Something you did…' },
  { id: 'blockers', none: 'Nothing blocks you', add: 'A blocker…' },
  { id: 'next', none: 'Nothing planned', add: 'A plan for today…' },
]
export const titleOf = (p: Part, day: string, today: string) =>
  p === 'did' ? spanTitle(day) : p === 'blockers' ? 'Blocked' : planTitle(day, today)

/** The small state icon of a line, by what happened (did), why it is blocked, or what comes next. */
export type Mark =
  | 'merged'
  | 'opened'
  | 'reviewed'
  | 'approved'
  | 'closed'
  | 'feedback'
  | 'shipped'
  | 'asked'
  | 'wall'
  | 'progress'
  | 'done'
  | 'question'
  | 'answer'
  | 'ci'
  | 'waiting'
  | 'threads'
  | 'tend'
  | 'continue'
  | 'pickup'
  | 'start'
  | 'review'
export const markOfDid = (lead: string): Mark => {
  const l = lead.toLowerCase()
  return l.startsWith('merged')
    ? 'merged'
    : l.startsWith('opened')
      ? 'opened'
      : l.startsWith('got approval') || l.startsWith('approved')
        ? 'approved'
        : l.startsWith('reviewed')
          ? 'reviewed'
          : l.startsWith('closed')
            ? 'closed'
            : l.startsWith('worked in')
              ? 'feedback'
              : l.startsWith('shipped')
                ? 'shipped'
                : l.startsWith('asked')
                  ? 'asked'
                  : l.startsWith('hit a wall')
                    ? 'wall'
                    : l.startsWith('progress')
                      ? 'progress'
                      : 'done'
}
export const markOfBlocker = (kind: Blocker['kind']): Mark =>
  kind === 'answer' ? 'question' : kind === 'ci' ? 'ci' : 'waiting'
export const markOfNext = (kind: Next['kind']): Mark => kind

/** One line of a part: a ticket, what happened to it (or what comes next), the project it belongs to. */
export type Line = { id: string; title: string; what: string; mark: Mark; project?: string; url?: string }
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

/** What a mark says in words: the label over the rows that share it, so no row needs a hover to say why it is there. */
export const MARK_WORDS: Record<Mark, string> = {
  merged: 'Merged',
  shipped: 'Shipped',
  approved: 'Approved',
  opened: 'Opened',
  feedback: 'Worked in review',
  reviewed: 'Reviewed',
  closed: 'Closed',
  progress: 'Progress',
  asked: 'Asked',
  wall: 'Hit a wall',
  done: 'Done',
  question: 'Waiting for your answer',
  ci: 'CI failing',
  waiting: 'Waiting for review',
  answer: 'Answer the agent',
  threads: 'Answer review threads',
  review: 'Review',
  tend: 'Get through review',
  continue: 'Keep going',
  pickup: 'Pick back up',
  start: 'Start',
}
const MARK_ORDER = Object.keys(MARK_WORDS) as Mark[]
export type Reason = { mark: Mark; lines: Line[] }
/** Lines under why they are there (the order above: what you can act on first); inside a reason, by project as before. */
export function groupReasons(lines: Line[]): Reason[] {
  const by = new Map<Mark, Line[]>()
  for (const l of inOrder(groupLines(lines))) by.set(l.mark, [...(by.get(l.mark) ?? []), l])
  return MARK_ORDER.filter((m) => by.has(m)).map((mark) => ({ mark, lines: by.get(mark)! }))
}

/** "2 to talk about", or nothing. */
export const pickedWords = (n: number) => (n > 0 ? `${n} to talk about` : '')

/** What a copy of only the picked lines holds: the three parts with just those tickets, and none of your own lines (they are not tickets). */
export function copyPicked(did: Did[], blockers: Blocker[], next: Next[], picked: Set<string>) {
  return asText(
    did.filter((x) => picked.has(x.id)),
    next.filter((x) => picked.has(x.id)),
    blockers.filter((x) => picked.has(x.id)),
  )
}
/** The whole page as Markdown: every part and your own lines. */
export const copyAll = (did: Did[], blockers: Blocker[], next: Next[], notes: Notes) =>
  asText(did, next, blockers, notes)
