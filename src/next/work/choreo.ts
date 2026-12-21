// Board choreography: the changes an agent makes on the Board (focus a box, open it, edit its text, add or remove a card, pin
// one) played one after another at a pace the eye can follow, not all at once: "quick but trackable". A pure sequencer
// (choreo.test.ts): the list of moves goes in, a timed plan comes out, and for any time t what is applied, where the pointer is,
// and the trail of steps (the one now, the last three faintly). Board.tsx plays it with timers; nothing here knows a screen.
//
// Pace: a move first GLIDES the pointer to its place (travelMs, the tour's own timing, never a teleport, none when the place is
// the one it is already at), then the change appears and the pointer DWELLS there a fixed short while (DWELL, one place for every
// number). Long runs are capped: past CAP beats the rest is ONE beat, "and N more changes". Any key or click skips to the end;
// reduced motion plays the same trail with no glide, all at once.
import { travelMs } from './tour.ts'
import type { Op } from './whiteboard.ts'

export type MoveKind = 'focus' | 'expand' | 'collapse' | 'add' | 'edit' | 'link' | 'remove' | 'pin'
/** One change. `op`: its index in the agent's list (moves and ops are one to one: what is applied is "the first n ops"). */
export type Move = { kind: MoveKind; at?: string; label: string; op: number }

export const DWELL: Record<MoveKind | 'more', number> = {
  focus: 450,
  expand: 450,
  collapse: 450,
  add: 600,
  edit: 700,
  link: 550,
  remove: 500,
  pin: 450,
  more: 700,
}
export const CAP = 6 // beats, the "and N more" one included
export const FOLLOW_MS = 20_000 // a message sent this recently, from here, is followed
export const TRAIL_PAST = 3
export const GLIDE_MAX = 640

const q = (t: string | undefined, k: string) => `“${(t ?? k.split('/').pop() ?? k).slice(0, 36)}”`

/** The agent's operations as moves, each with a few plain words (`title`: how the board names a key). */
export function movesOf(ops: readonly Op[], title: (key: string) => string | undefined = () => undefined): Move[] {
  return ops.map((o, op): Move => {
    switch (o.op) {
      case 'focus':
        return { kind: 'focus', at: o.at, label: `Looks at ${q(title(o.at), o.at)}`, op }
      case 'expand':
        return { kind: 'expand', at: o.at, label: `Opens ${q(title(o.at), o.at)}`, op }
      case 'collapse':
        return { kind: 'collapse', at: o.at, label: `Closes ${q(title(o.at), o.at)}`, op }
      case 'box':
      case 'visual':
        return o.keep
          ? { kind: 'pin', at: o.in, label: `Pins ${q(o.title, o.id)}`, op }
          : { kind: 'add', at: o.in, label: `Adds ${q(o.title, o.id)}`, op }
      case 'visual':
        return o.keep
          ? { kind: 'pin', at: o.in, label: `Pins ${q(o.title, o.id)}`, op }
          : { kind: 'add', at: o.in, label: `Draws ${q(o.title, o.id)}`, op }
      case 'note':
        return { kind: o.keep ? 'pin' : 'edit', at: o.at, label: `Writes on ${q(title(o.at), o.at)}`, op }
      case 'link':
        return {
          kind: o.keep ? 'pin' : 'link',
          at: o.from,
          label: `Links ${q(title(o.from), o.from)} to ${q(title(o.to), o.to)}`,
          op,
        }
      case 'remove':
        return { kind: 'remove', label: `Removes ${q(title(o.id), o.id)}`, op }
    }
  })
}

export type Beat = {
  i: number
  kind: MoveKind | 'more'
  at?: string
  label: string
  /** ops applied once this beat's change has appeared (the first `to` of the list) */
  to: number
  startMs: number // the pointer starts toward its place
  glideMs: number
  dwellMs: number
  /** the change appears (start + glide) */
  showMs: number
  endMs: number
}
export type Plan = { beats: Beat[]; total: number; ops: number; grouped: number }

export type PlanOpts = {
  reduced?: boolean
  cap?: number
  /** pixels between two places on the board, when known (the glide is longer for a longer way, as the tour's is) */
  dist?: (from: string | undefined, to: string | undefined) => number | undefined
}

export function planOf(moves: readonly Move[], o: PlanOpts = {}): Plan {
  const cap = Math.max(2, o.cap ?? CAP)
  const grouped = moves.length > cap ? moves.length - (cap - 1) : 0
  const shown = grouped ? moves.slice(0, cap - 1) : moves
  const rest = grouped ? moves.slice(cap - 1) : []
  const items: { kind: Beat['kind']; at?: string; label: string; to: number }[] = shown.map((m) => ({
    kind: m.kind,
    at: m.at,
    label: m.label,
    to: m.op + 1,
  }))
  if (rest.length)
    items.push({
      kind: 'more',
      at: rest.at(-1)?.at,
      label: `and ${rest.length} more change${rest.length === 1 ? '' : 's'}`,
      to: moves.length,
    })
  let t = 0,
    here: string | undefined
  const beats = items.map((m, i): Beat => {
    const moves = m.at !== undefined && m.at !== here
    const glide = o.reduced || !moves ? 0 : Math.min(GLIDE_MAX, travelMs(o.dist?.(here, m.at) ?? 380))
    const dwell = o.reduced ? 0 : DWELL[m.kind]
    const b: Beat = {
      i,
      kind: m.kind,
      at: m.at,
      label: m.label,
      to: m.to,
      startMs: t,
      glideMs: glide,
      dwellMs: dwell,
      showMs: t + glide,
      endMs: t + glide + dwell,
    }
    t = b.endMs
    if (m.at !== undefined) here = m.at
    return b
  })
  return { beats, total: t, ops: moves.length, grouped }
}

export type Frame = {
  /** ops applied: the first `applied` of the agent's list are on the board */
  applied: number
  /** the beat the pointer is on or travelling to (-1: not started) */
  cur: number
  /** the place the pointer is at or going to */
  at?: string
  /** the trail, oldest first: the step now (state 'now'), the last three before it ('past', 1 the newest of them … 3) */
  trail: { i: number; label: string; state: 'now' | 'past'; age: number }[]
  done: boolean
}

/** Where the choreography is at time t (ms from its start). At or after `total` everything is applied. */
export function frameAt(plan: Plan, t: number): Frame {
  let cur = -1,
    applied = 0
  for (const b of plan.beats) {
    if (b.startMs <= t) cur = b.i
    if (b.showMs <= t) applied = b.to
  }
  const done = t >= plan.total
  if (done) applied = plan.ops
  const trail =
    cur < 0
      ? []
      : plan.beats.slice(Math.max(0, cur - TRAIL_PAST), cur + 1).map((b) => ({
          i: b.i,
          label: b.label,
          state: b.i === cur ? ('now' as const) : ('past' as const),
          age: cur - b.i,
        }))
  return { applied, cur, at: plan.beats[cur]?.at, trail, done }
}
/** The last frame, for a skip. */
export const endOf = (plan: Plan): Frame => frameAt(plan, plan.total)

/** The next time (ms) at which something changes after t: a pointer starts, a change appears, a beat ends; undefined at the end. */
export function nextAt(plan: Plan, t: number): number | undefined {
  let best: number | undefined
  for (const b of plan.beats)
    for (const x of [b.startMs, b.showMs, b.endMs]) if (x > t && (best === undefined || x < best)) best = x
  return best
}

export type FollowFacts = {
  now: number
  /** the Board is on screen, in a visible tab */
  looking: boolean
  /** when you sent the words that caused this (ms), if you did */
  askedAt?: number
  /** since when you have been looking at this board without a break (ms) */
  lookingSince?: number
  /** you are already following a sequence here, one that is playing or ended a moment ago */
  following?: boolean
}
/** Play it for you only when you are looking at this board and either sent the words that caused it a moment ago or have been
 *  there since you sent them (or are already following another here). Otherwise it never moves your view. */
export function follows(f: FollowFacts): boolean {
  if (!f.looking) return false
  if (f.following) return true
  if (f.askedAt === undefined) return false
  return f.now - f.askedAt <= FOLLOW_MS || (f.lookingSince !== undefined && f.lookingSince <= f.askedAt)
}
