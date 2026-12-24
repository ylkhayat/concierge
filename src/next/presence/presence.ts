// Presence: how one agent stands, where its cursor is, and what your look at it does. One grammar for every page
// (dev/overhaul/presence.md is the spec; the lab that plays it is /?gallery=presence, src/dev/PresenceLab.tsx).
//   a phase     how the agent stands: arriving, queued, thinking, working, asks, done, failed, gone
//   an event    what moves it from one phase to the next; an event a phase has no line for changes nothing
//   a place     where its cursor is: the chat box it was born in, its seat (home), or the spot on the page it works on
//   a look      focus is at once; what a look DOES (a mark read, a question opened) waits until you stay (the dwell)
// Pure (presence.test.ts). Nothing here draws: the strip, the cursor and the chat box read it.

export type Phase = 'arriving' | 'queued' | 'thinking' | 'working' | 'asks' | 'done' | 'failed' | 'gone'
export type Event =
  | 'seated' // its cursor reached its seat, and a machine has it
  | 'queue' // no machine is free
  | 'think' // it reads, plans, or a machine took it from the queue
  | 'work' // it acts on something that has a place on the page
  | 'ask' // it needs a decision of yours
  | 'answer' // you answered
  | 'finish' // nothing is left
  | 'fail' // it could not go on
  | 'retry' // the failure's remedy was pressed
  | 'seen' // you stayed on it long enough to have read how it ended
  | 'stop' // you stopped it, or set a failure aside

export const PHASES: readonly Phase[] = ['arriving', 'queued', 'thinking', 'working', 'asks', 'done', 'failed', 'gone']

/** What each phase becomes on each event. A phase with no line for an event stays as it is. */
export const NEXT: Record<Phase, Partial<Record<Event, Phase>>> = {
  arriving: { seated: 'thinking', queue: 'queued', fail: 'failed', stop: 'gone' },
  queued: { think: 'thinking', fail: 'failed', stop: 'gone' },
  thinking: { work: 'working', ask: 'asks', finish: 'done', fail: 'failed', queue: 'queued', stop: 'gone' },
  working: { think: 'thinking', ask: 'asks', finish: 'done', fail: 'failed', stop: 'gone' },
  asks: { answer: 'thinking', fail: 'failed', stop: 'gone' },
  // (new words for an agent that had finished start it again; a failure leaves only by its remedy or by your hand)
  done: { seen: 'gone', think: 'thinking', stop: 'gone' },
  failed: { retry: 'thinking', stop: 'gone' },
  gone: {},
}

export const can = (p: Phase, e: Event): boolean => NEXT[p][e] !== undefined
export const next = (p: Phase, e: Event): Phase => NEXT[p][e] ?? p

/** The tone of a phase (design/tone.ts): one meaning a colour, the same as everywhere else in the app. */
export type Tone = 'run' | 'wait' | 'ok' | 'fail' | 'idle'
/** How its cursor moves while it stands in a phase. `breathe` is the only loop, and only while work goes on. */
export type Motion = 'travel' | 'breathe' | 'still' | 'none'
export type Look = { tone: Tone; motion: Motion; words: string; leaves: string }

/** How each phase reads. The words are the seat's tip and the row's hint: what it is doing, plainly. */
export const LOOK: Record<Phase, Look> = {
  arriving: { tone: 'run', motion: 'travel', words: 'starting', leaves: 'it reaches its seat' },
  queued: { tone: 'idle', motion: 'still', words: 'waiting for a machine', leaves: 'a machine is free' },
  thinking: { tone: 'run', motion: 'breathe', words: 'thinking', leaves: 'it acts, asks or ends' },
  working: { tone: 'run', motion: 'breathe', words: 'working', leaves: 'it thinks, asks or ends' },
  asks: { tone: 'wait', motion: 'still', words: 'waiting for you', leaves: 'you answer' },
  done: { tone: 'ok', motion: 'still', words: 'finished', leaves: 'you have seen it' },
  failed: { tone: 'fail', motion: 'still', words: 'failed', leaves: 'you retry it or set it aside' },
  gone: { tone: 'idle', motion: 'none', words: 'gone', leaves: '' },
}

/** Where a cursor is: the chat box (where the words that made it were sent), its seat in the strip, a spot on the page. */
export type Place = 'box' | 'seat' | 'spot' | 'nowhere'

/**
 * Where an agent's cursor is. Its seat is home. Only the agent you are on leaves its seat for the page, and only for
 * something that has a place there: what it works on, or what it asks about. Every other agent stays in its seat and
 * says how it stands there, so two cursors never move the page at once.
 */
export function placeOf(p: Phase, focused: boolean, hasSpot = true): Place {
  if (p === 'gone') return 'nowhere'
  if (p === 'arriving') return 'box'
  return focused && hasSpot && (p === 'working' || p === 'asks') ? 'spot' : 'seat'
}

/** What the screen does when an agent's place or phase changes: one move at most, and one mark at most. */
export type Cue = { move?: 'born' | 'out' | 'home' | 'on' | 'leave'; mark?: 'call' | 'ok' | 'fail' }

export function cueOf(
  was: { phase: Phase; focused: boolean; hasSpot?: boolean } | undefined,
  now: { phase: Phase; focused: boolean; hasSpot?: boolean },
): Cue {
  const from = was ? placeOf(was.phase, was.focused, was.hasSpot) : 'nowhere'
  const to = placeOf(now.phase, now.focused, now.hasSpot)
  const cue: Cue = {}
  if (to === 'nowhere') {
    if (from !== 'nowhere') cue.move = 'leave'
  } else if (from === 'nowhere') {
    // (it is simply there: in the box it was sent from, or, on a page just opened, where it already stood)
  } else if (from === 'box') cue.move = 'born'
  else if (from === 'seat' && to === 'spot') cue.move = 'out'
  else if (from === 'spot' && to === 'seat') cue.move = 'home'
  else if (from === 'spot' && to === 'spot' && was?.phase !== now.phase) cue.move = 'on'
  // a mark is said once, when the phase is entered
  if (was?.phase !== now.phase) {
    if (now.phase === 'asks') cue.mark = 'call'
    if (now.phase === 'done') cue.mark = 'ok'
    if (now.phase === 'failed') cue.mark = 'fail'
  }
  return cue
}

// ── your look ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** The one grace of the app: Confirm's drain, the front desk's wait before it sends, and the dwell of a look. */
export const GRACE_MS = 3000

/** What you are on (an agent's key, or 'desk'), since when, and whether you stayed. */
export type Attention = { on: string; since: number; settled: boolean }

/** You went to something: at once, and unsettled. Going to what you are already on changes nothing. */
export const attend = (a: Attention | undefined, on: string, now: number): Attention =>
  a?.on === on ? a : { on, since: now, settled: false }

/** Time passed: a look that lasted the dwell is settled, once. */
export const settle = (a: Attention, now: number, dwell = GRACE_MS): Attention =>
  a.settled || now - a.since < dwell ? a : { ...a, settled: true }

/** How much of the dwell is left, 1 (just arrived) to 0 (settled). */
export const dwellLeft = (a: Attention, now: number, dwell = GRACE_MS): number =>
  a.settled || dwell <= 0 ? 0 : Math.min(1, Math.max(0, 1 - (now - a.since) / dwell))

/**
 * What a settled look does to the agent it rests on. Passing over an agent on the way to another does none of it.
 *   asks     its question opens in the chat box
 *   done     it has been seen: it leaves its seat
 *   failed   its reason opens, with the remedy
 */
export type Settled = { open: 'question' | 'reason' } | { event: 'seen' } | undefined
export const settledOf = (p: Phase): Settled =>
  p === 'asks'
    ? { open: 'question' }
    : p === 'failed'
      ? { open: 'reason' }
      : p === 'done'
        ? { event: 'seen' }
        : undefined

// ── a message on its way ────────────────────────────────────────────────────────────────────────────────────────────
/**
 * How long your words wait before they leave the chat box. Words for the agent you are on go at once: you chose it.
 * Words the front desk routed wait the grace, with where they go shown and a way to change it.
 */
export const waitOf = (to: 'focused' | 'routed', grace = GRACE_MS): number => (to === 'focused' ? 0 : grace)
