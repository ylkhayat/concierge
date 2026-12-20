// The Board's conversation, as pure data (Chat.tsx draws it): the exchanges grouped into turns (your words and what the
// agent answered, or a run nobody asked for in words), and for each agent message the changes it made to the board, as a
// few chips. Pure: no React, no DOM (chat.test.ts).
//
// Where a chip's change comes from (shown on the chip, said in its tip):
//   real    the message's own ```board block: the agent drew it with those words, and the server stored it on that line
//           (Activity.board, shared/board.ts). The link message -> change is exact.
//   derived nothing was drawn, so the page read the reply's words for the boxes they name (whiteboard.ts autoOps: a path,
//           a check, a thread number). Honest only as "its words name these"; it is not stored and not the agent's act.
import type { BoardOp } from '../../../shared/board.ts'
import { plain, type Exchange } from './board.ts'

export type Msg = {
  key: string
  who: 'you' | 'agent'
  text: string
  at: string
  failed?: boolean
  lead?: string // an agent message that opened a run nobody asked for: what the run was
}
/** One turn of the conversation: what you said and the agent's answer to it, or a run's own words. */
export type Turn = { key: string; at: string; exchange: string; msgs: Msg[]; day: string; newDay: boolean }

const dayOf = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** The turns, oldest first. A day's first turn says so (`newDay`: the lane draws a quiet day line there). A run with no
 *  words yet (still at work) is no turn: the lane's own "working" row stands for it. */
export function turnsOf(xs: Exchange[]): Turn[] {
  const out: Turn[] = []
  for (const x of xs) {
    const msgs: Msg[] = []
    if (x.kind === 'you') {
      msgs.push({ key: `${x.key}:you`, who: 'you', text: plain(x.ask), at: x.at })
      if (x.reply) msgs.push({ key: `${x.key}:agent`, who: 'agent', text: x.reply, at: x.at, failed: x.failed })
    } else if (x.reply)
      msgs.push({ key: `${x.key}:agent`, who: 'agent', text: x.reply, at: x.at, failed: x.failed, lead: plain(x.ask) })
    else continue
    const day = dayOf(x.at)
    out.push({ key: x.key, at: x.at, exchange: x.key, msgs, day, newDay: !out.length || out.at(-1)!.day !== day })
  }
  return out
}

export type ChipIcon = 'moved' | 'opened' | 'closed' | 'added' | 'noted' | 'linked' | 'removed' | 'more'
export type Chip = {
  key: string
  icon: ChipIcon
  verb: string
  label: string // "Opened: Solution +2"
  keys: string[] // the boxes it touched (what a hover lights on the map)
  real: boolean // the agent's own drawing (true) or read from its words (false)
}
const VERB: Record<BoardOp['op'], [ChipIcon, string]> = {
  focus: ['moved', 'Moved to'],
  expand: ['opened', 'Opened'],
  collapse: ['closed', 'Closed'],
  box: ['added', 'Added'],
  visual: ['added', 'Added'],
  note: ['noted', 'Noted on'],
  link: ['linked', 'Linked'],
  remove: ['removed', 'Removed'],
}
/** The boxes an operation touches: where it acts (and, for a link, both ends). */
export function keysOf(o: BoardOp): string[] {
  switch (o.op) {
    case 'focus':
    case 'expand':
    case 'collapse':
    case 'note':
      return [o.at]
    case 'box':
    case 'visual':
      return [o.id]
    case 'link':
      return [o.from, o.to]
    case 'remove':
      return [o.id]
  }
}
/** What an operation reads as: the title of the box (or its own, for one it adds); a link says both ends. */
const nameOf = (o: BoardOp, title: (k: string) => string | undefined) =>
  o.op === 'box'
    ? o.title
    : o.op === 'link'
      ? keysOf(o)
          .map((k) => title(k) ?? k.split('/').pop()!)
          .join(' to ')
      : (title(keysOf(o)[0]) ?? keysOf(o)[0].split('/').pop()!)

/** The chips of one message's operations: one per kind of change (what was opened, what was added …), the first name and
 *  a count, at most `most` (the rest in one "more" chip that lights all of theirs). Kinds are in the order they first came. */
export function chipsOf(
  ops: BoardOp[] | undefined,
  real: boolean,
  title: (key: string) => string | undefined,
  most = 3,
): Chip[] {
  if (!ops?.length) return []
  const by = new Map<BoardOp['op'], { names: string[]; keys: string[] }>()
  for (const o of ops) {
    const g = by.get(o.op) ?? { names: [], keys: [] }
    const n = nameOf(o, title)
    if (!g.names.includes(n)) g.names.push(n)
    for (const k of keysOf(o)) if (!g.keys.includes(k)) g.keys.push(k)
    by.set(o.op, g)
  }
  const all: Chip[] = [...by].map(([op, g]) => ({
    key: op,
    icon: VERB[op][0],
    verb: VERB[op][1],
    label: `${VERB[op][1]}: ${g.names[0]}${g.names.length > 1 ? ` +${g.names.length - 1}` : ''}`,
    keys: g.keys,
    real,
  }))
  if (all.length <= most) return all
  const rest = all.slice(most - 1)
  return [
    ...all.slice(0, most - 1),
    {
      key: 'more',
      icon: 'more',
      verb: 'More',
      label: `+${rest.length} more`,
      keys: [...new Set(rest.flatMap((c) => c.keys))],
      real,
    },
  ]
}

/** An exchange's chips: its own drawing when it has one, else what its words name (`derived`, from whiteboard autoOps). */
export const chipsOfExchange = (
  x: Pick<Exchange, 'ops'>,
  derived: BoardOp[],
  title: (key: string) => string | undefined,
): Chip[] => (x.ops?.length ? chipsOf(x.ops, true, title) : chipsOf(derived, false, title))

/** The boxes a set of chips touched, each once: what pulses when the reply that made them arrives live. */
export const touchedBy = (chips: Chip[]): string[] => [...new Set(chips.flatMap((c) => c.keys))]

/** What is said in the lane: the turns, and between them the quiet status lines (a push, the checks, comments), by time. */
export type Row =
  { kind: 'turn'; at: string; turn: Turn } | { kind: 'event'; at: string; key: string; icon: string; label: string }
export function laneOf(turns: Turn[], events: { key: string; at: string; icon: string; label: string }[]): Row[] {
  const rows: Row[] = [
    ...turns.map((turn): Row => ({ kind: 'turn', at: turn.at, turn })),
    ...events.map((e): Row => ({ kind: 'event', ...e })),
  ]
  // (stable: a status at the same moment as a turn comes after it)
  return rows
    .map((r, i) => [r, i] as const)
    .sort(([a, i], [b, j]) => Date.parse(a.at) - Date.parse(b.at) || i - j)
    .map(([r]) => r)
}
/** The checkpoint icons that are status, not talk. */
export const STATUS_ICONS = new Set([
  'push',
  'ci-red',
  'ci-green',
  'comments',
  'approved',
  'merged',
  'rebase',
  'publish',
])
