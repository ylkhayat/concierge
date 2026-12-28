// The findings of a review on the Board (Findings.tsx, mindmap.ts), as pure functions (check.test.ts): their order, their
// keys on the map, and the room the list has under it. No new reading by an agent: the findings are the
// ones the review already wrote (shared/findings.ts reads each; one with no severity counts as a note).
import { isBlocking, readFinding, type Sev } from '../../../shared/findings.ts'

export type Found = { id: string; path?: string; line?: number; end?: number; body: string; dropped: boolean }
export type CheckItem = Found & { sev: Sev; title: string; rest: string; where: string }

const RANK: Record<Sev, number> = { blocker: 0, high: 1, medium: 2, low: 3, note: 4 }
/** A grade in one word, as the counts say it: what blocks the change is Blocking, whichever of the two grades it has. */
export const WORD: Record<Sev, string> = {
  blocker: 'Blocking',
  high: 'Blocking',
  medium: 'Medium',
  low: 'Low',
  note: 'Note',
}
const whereOf = (f: Found) => (f.path ? `${f.path.split('/').pop()}${f.line ? `:${f.line}` : ''}` : 'The whole PR')

/** The findings to check, the gravest first (the review's own order within a severity). A dropped one keeps its place: the
 *  row under the keys does not leave them, so x again keeps the same one and ↓ goes on from it. */
export function toCheck(findings: Found[]): CheckItem[] {
  return findings
    .map((f, i) => ({ ...f, ...readFinding(f.body), where: whereOf(f), i }))
    .sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.i - b.i)
    .map(({ i: _i, ...f }) => f)
}

/** The finding whose words are shown: the one chosen while it is still listed, else the first kept one, else the first. */
export const pickFinding = (list: CheckItem[], chosen?: string): CheckItem | undefined =>
  list.find((f) => f.id === chosen) ?? list.find((f) => !f.dropped) ?? list[0]

// --- on the map -------------------------------------------------------------------------------------------------------

const KEY = 'finding:'
/** A finding's card on the map, by key (a tour, the pointer and a click name it), and back. */
export const findingKey = (id: string) => `${KEY}${id}`
export const findingOf = (key: string) => (key.startsWith(KEY) ? key.slice(KEY.length) : undefined)

/** Which card stays when not all have room: what blocks first, what you dropped last. */
export const findingRank = (f: { sev: Sev; dropped: boolean }) => (f.dropped ? 4 : isBlocking(f.sev) ? 0 : 2)

// --- the list's room under the map ------------------------------------------------------------------------------------

export const LIST_HEAD = 36, // its heading's line (--pane-head-h)
  LIST_ROW = 32,
  LIST_PAD = 12
const LIST_LEAST = 200, // the chosen one's words need this much, however few the rows
  MAP_LEAST = 300, // the map still draws its parts
  LIST_MOST = 0.56 // of the field, where there are many
/** How much of a field `h` high the list takes: all its rows where the map keeps its room, else over half of the field
 *  at most, and it scrolls. */
export function listRoom(n: number, h: number): number {
  const all = Math.max(LIST_LEAST, LIST_HEAD + n * LIST_ROW + LIST_PAD)
  return Math.round(Math.max(0, Math.min(all, Math.max(h * 0.5, Math.min(h - MAP_LEAST, h * LIST_MOST)))))
}

/** What the list keeps of its `room` when the lane opens `over` its lower part: the rest, or nothing when fewer than
 *  three rows would be left (the lane has the place, and folds when the findings are asked for). */
export const footLeftOf = (room: number, over: number): number => {
  const left = room - Math.max(0, over)
  return over <= 0 || left >= LIST_HEAD + 3 * LIST_ROW + LIST_PAD ? left : 0
}
