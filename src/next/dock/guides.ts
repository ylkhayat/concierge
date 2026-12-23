// The guides: the assistant walking you through something, each one a JOURNEY like an agent's. A guide has a cursor of its own
// (cursor/cursor.ts createCursor), a card of its own (assistant.ts createAssistant), a colour of its own (cursor/hue.ts) and a
// seat in the agents strip (desk.ts guideSeat: its step count, "1/3"). Several can be under way beside the agents; exactly one,
// or none, is SHOWN: its cursor is on the stage and its card is over the box, and only that one moves the page. The others
// keep their place (their step, their answer on its way) and move nothing until the person goes to their seat.
//   start    a question or "guide me through…": a new guide, shown at once (a question on the page of the shown guide
//            continues that one, with its history)
//   park     the person goes elsewhere (another seat, another page) while it is still walking or thinking: it keeps its seat
//   end      Esc, Stop, its last step dismissed, or leaving its page once it has said everything: its seat goes
// Pure but for what it is given (the stage, the sender): guides.test.ts.
import { createCursor, type Cursor, type Stage } from '../cursor/cursor.ts'
import { freeHue } from '../cursor/hue.ts'
import { createAssistant, type Assistant, type Sender } from './assistant.ts'
import { wheel, type GuideSeat } from './desk.ts'

export type Guide = {
  key: string // guide:<n>
  q: string
  /** the dock's key of the page it walks (where it was asked; the page its cursor opened since) */
  page: string
  since: string
  hue: number
  cur: Cursor
  card: Assistant
}
/** How many guides keep a seat at once: one more ends the oldest that is not shown. */
export const MAX_GUIDES = 3

/** At work: thinking, or on a walk (its last step read is still a walk, until it is dismissed). */
export const busy = (g: Guide): boolean => {
  const c = g.card.get()
  return g.cur.get().phase !== 'off' || c?.state === 'thinking' || c?.state === 'streaming'
}
/** Still has something to do when the person leaves: an answer on its way, or steps not yet read. */
const unfinished = (g: Guide): boolean => {
  const s = g.cur.get(),
    c = g.card.get()
  return (
    s.phase === 'thinking' ||
    (s.phase === 'tour' && s.mode !== 'done') ||
    c?.state === 'thinking' ||
    c?.state === 'streaming'
  )
}

/** A guide as the strip seats it. */
export function seatOf(g: Guide, shown: boolean): GuideSeat {
  const s = g.cur.get()
  const step = s.phase === 'tour' && s.tour.steps.length > 1 ? { i: s.i, n: s.tour.steps.length } : undefined
  // (the one on screen is at work; one that waits for the person to come back is an outline, as an agent waiting its turn)
  const moving = shown && !(s.phase === 'tour' && s.mode !== 'playing')
  return {
    key: g.key,
    kind: 'guide',
    id: g.key,
    label: 'Guide',
    title: g.q,
    run: g.key,
    state: moving ? 'running' : 'queued',
    since: g.since,
    hue: g.hue,
    page: g.page,
    ...(step && { step }),
  }
}

export type Guides = ReturnType<typeof createGuides>
export function createGuides(stage: Stage, o: { send?: Sender; now?: () => number } = {}) {
  let all: Guide[] = []
  let on: string | undefined
  let n = 0
  let snap: { seats: GuideSeat[]; on?: string } = { seats: [] }
  const subs = new Set<() => void>()
  const offs = new Map<string, (() => void)[]>()
  const shown = () => all.find((g) => g.key === on)
  const fire = () => {
    // one that is neither at work nor has a card to show is over
    for (const g of all.filter((g) => !busy(g) && !(g.key === on && g.card.get()))) drop(g)
    const live = all.filter(busy)
    snap = { seats: live.map((g) => seatOf(g, g.key === on)), ...(live.some((g) => g.key === on) && { on }) }
    wheel.guide = snap.on
    for (const f of subs) f()
  }
  const drop = (g: Guide) => {
    for (const off of offs.get(g.key) ?? []) off()
    offs.delete(g.key)
    all = all.filter((x) => x !== g)
    if (on === g.key) {
      on = undefined
      stage.show(undefined)
    }
  }
  const show = (g: Guide | undefined) => {
    on = g?.key
    stage.show(g?.cur, g?.hue)
  }
  const store = {
    /** The guides at work as seats, and which one is shown (none: no guide has the page). The same object until one changes. */
    get: () => snap,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    list: (): readonly Guide[] => all,
    shown,
    has: (g: Guide) => all.includes(g),
    /** A new guide, shown at once. `taken`: the hues of the cursors already in the strip (it takes another). */
    start(q: string, page: string, taken: readonly number[] = []): Guide {
      const was = shown()
      if (was && !unfinished(was)) store.stop(was.key)
      const g: Guide = {
        key: `guide:${++n}`,
        q,
        page,
        since: new Date((o.now ?? Date.now)()).toISOString(),
        hue: freeHue([...taken, ...all.map((x) => x.hue)], n),
        cur: createCursor(),
        card: createAssistant(o.send),
      }
      all = [...all, g]
      // (it thinks from its first moment: a guide is never a seat with nothing in it)
      g.cur.think({ ask: q, stop: () => g.card.close() })
      offs.set(g.key, [g.cur.subscribe(fire), g.card.subscribe(fire)])
      // (no room: the oldest one waiting elsewhere ends)
      while (all.length > MAX_GUIDES) store.stop(all.find((x) => x !== g)!.key)
      show(g)
      fire()
      return g
    },
    /** The person goes to a guide's seat (it has the page again), or away from the one shown (`undefined`: it is parked if it
     *  still has something to do, else it ends). */
    focus(key: string | undefined): Guide | undefined {
      const was = shown(),
        g = all.find((x) => x.key === key)
      if (was && was !== g && !unfinished(was)) store.stop(was.key)
      show(g)
      fire()
      return g
    },
    /** Stop: its answer is aborted, its cursor leaves, its seat goes. */
    stop(key: string): boolean {
      const g = all.find((x) => x.key === key)
      if (!g) return false
      g.cur.close()
      g.card.close()
      if (all.includes(g)) drop(g)
      fire()
      return true
    },
    /** The page on screen changed. `byCursor`: the shown guide's own cursor opened it, so the guide is there now. Otherwise
     *  the person left: a guide with something still to do keeps its seat and waits; one that has said everything ends
     *  (its card follows once when it took the person there itself: assistant.ts forget). */
    moved(page: string, byCursor = false) {
      const g = shown()
      if (!g || g.page === page) return
      if (byCursor) {
        g.page = page
        g.card.forget(page)
        return fire()
      }
      if (unfinished(g)) {
        show(undefined)
        return fire()
      }
      g.card.forget(page)
      if (g.card.get()?.key === page) {
        g.page = page
        return fire()
      }
      store.stop(g.key)
    },
  }
  return store
}
