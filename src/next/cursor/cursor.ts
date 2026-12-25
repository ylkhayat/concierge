// The Concierge cursor: ONE is drawn, for the whole app, mounted once in the shell (Cursor.tsx draws it). A guide has a cursor
// of its own (createCursor: its state lives on while another is on screen), and `cursor` is the stage: the one cursor the
// page shows now, put there with cursor.show (dock/guides.ts: the focused guide's). Only the one on the stage moves the page.
//   c.think({ ask, stop })          it comes out of the chat box and waits, while an answer is made
//   c.play({ steps, find, … })      it goes to each step's element, presses it if the step opens, and says the sentence there
//   c.close()                       it leaves
// A page's own surface that must move to show a step (the Codebase map's camera) gives `reveal`, called when a step's turn comes,
// and `find`, asked every frame until the element is there. The state is playOn's (work/tourPlayer.ts): playing, paused, done.
import { playOn, type Mode, type PlayEvent } from '../work/tourPlayer.ts'

export type Step = { at: string; say: string; open?: true }
export type Tour = {
  steps: Step[]
  find: (at: string) => Element | undefined
  /** make the step's place visible (a camera, a fold): called once each time the step is gone to */
  reveal?: (s: Step) => void
  /** press what the step opens (nothing given: it opens nothing) */
  open?: (s: Step) => void
  /** none of the places left is on screen: the walk ended without them */
  lost?: () => void
  /** it never goes on by itself: each step waits for the person (Next, Back, the arrows, a dot) */
  manual?: boolean
  /** the last step has been read and its door opened: what comes next (ask again with what it shows) */
  then?: () => void
}
export type State =
  | { phase: 'off' }
  | { phase: 'thinking'; ask: string; stop?: () => void }
  | { phase: 'tour'; id: number; tour: Tour; i: number; mode: Mode }

export function createCursor() {
  let state: State = { phase: 'off' }
  let ids = 0
  const subs = new Set<() => void>()
  const set = (s: State) => {
    state = s
    for (const f of subs) f()
  }
  return {
    get: () => state,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    think: (o: { ask: string; stop?: () => void }) => set({ phase: 'thinking', ...o }),
    play(tour: Tour) {
      if (tour.steps.length) set({ phase: 'tour', id: ++ids, tour, i: 0, mode: tour.manual ? 'paused' : 'playing' })
    },
    act(e: PlayEvent) {
      if (state.phase !== 'tour') return
      const q = playOn({ i: state.i, n: state.tour.steps.length, mode: state.mode }, e)
      // (a walk by hand never plays: asked to play again, it goes back to its first step and waits there)
      const p = state.tour.manual && q.mode === 'playing' ? { ...q, mode: 'paused' as const } : q
      if (p.i !== state.i || p.mode !== state.mode) set({ ...state, i: p.i, mode: p.mode })
    },
    /** It leaves; what it was waiting for is stopped. True when it was there. */
    close() {
      if (state.phase === 'off') return false
      const stop = state.phase === 'thinking' ? state.stop : undefined
      set({ phase: 'off' })
      stop?.()
      return true
    },
    /** The answer came without a walk, or not at all: the wait ends, nothing is stopped. */
    rest: () => state.phase === 'thinking' && set({ phase: 'off' }),
  }
}
export type Cursor = ReturnType<typeof createCursor>

const OFF: State = { phase: 'off' }
/** The stage: the one cursor that is drawn, or none. What is not on it keeps its state and moves nothing. */
export function createStage() {
  let on: Cursor | undefined, hue: number | undefined, off: (() => void) | undefined
  const subs = new Set<() => void>()
  const fire = () => {
    for (const f of subs) f()
  }
  return {
    /** Put a cursor on the stage (in its colour: a hue of cursor/hue.ts, none for the accent), or clear it. */
    show(c: Cursor | undefined, h?: number) {
      if (c === on && h === hue) return
      off?.()
      on = c
      hue = c ? h : undefined
      off = c?.subscribe(fire)
      fire()
    },
    shown: () => on,
    hue: () => hue,
    get: (): State => on?.get() ?? OFF,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    act: (e: PlayEvent) => on?.act(e),
    /** The cursor on the stage leaves (and what it waited for is stopped). True when one was there. */
    close: () => on?.close() ?? false,
  }
}
export type Stage = ReturnType<typeof createStage>
export const cursor = createStage()
