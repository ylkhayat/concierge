// The dock's store: what the one chat box under the whole app is bound to right now, and what is kept per target. The box
// (ChatDock.tsx) is mounted once in the shell; the pages do not draw it, they REGISTER what it should be for them
// (a PR, a ticket, a stack: the target's key, its mode, its words and controls, and the composer element) with a layout
// effect. Drafts stay in draft.ts (keyed pr:<id>, ticket:<id>); what else is per target, the in-flight send, where the
// last words went, a routing decision waiting its moment, lives in a slice here, so a box that is the same box for every
// target never shows one target's state on another. Pure (no React but the hook at the foot), tested on its own.
import { useSyncExternalStore } from 'react'

/** What every registrant has: a stable id of the page that registers, and the key of its target. */
export type Reg = { id: string; key: string }
/** `back`: the note's one action, "Back" unless `label` names it ("Open"). */
export type Note = { text: string; back?: () => void; at: number; tone?: 'move' | 'hint'; label?: string }
export type Chip = { label: string; go: () => void; routeId: string; why?: string }
export type Snapshot<C extends Reg> = { ctx?: C; note?: Note; chip?: Chip; rev: number }
type Timers = { set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void }

export const NOTE_MS = 4000 // "Moved to Board · Back"
export const CHIP_MS = 8000 // "Open Board?"

const shallow = (a: object, b: object) => {
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  const ks = Object.keys(x)
  return ks.length === Object.keys(y).length && ks.every((k) => Object.is(x[k], y[k]))
}

export function createDock<C extends Reg>(
  timers: Timers = {
    set: (f, ms) => setTimeout(f, ms),
    clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  },
) {
  let snap: Snapshot<C> = { rev: 0 }
  const subs = new Set<() => void>()
  const registrants = new Set<string>()
  const slices = new Map<string, Record<string, unknown>>()
  const sliceSubs = new Set<() => void>()
  let noteTimer: unknown, chipTimer: unknown
  // for the check that a page switch hands over in one step: how many ids were registered at once, at most, and how
  // many times the box had nobody (the shell's own hint then) after a page had it
  const stats = { handovers: 0, maxRegistrants: 0, gaps: 0, publishes: 0 }
  const set = (next: Partial<Snapshot<C>>) => {
    snap = { ...snap, ...next, rev: snap.rev + 1 }
    subs.forEach((f) => f())
  }
  const clearNote = () => {
    timers.clear(noteTimer)
    if (snap.note) set({ note: undefined })
  }
  const clearChip = () => {
    timers.clear(chipTimer)
    if (snap.chip) set({ chip: undefined })
  }
  return {
    stats,
    get: () => snap,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    registrants: () => [...registrants],
    /** A page says what the box is for it. Called on every commit of the page: a change of nothing is not a change. */
    publish(ctx: C) {
      stats.publishes++
      registrants.add(ctx.id)
      stats.maxRegistrants = Math.max(stats.maxRegistrants, registrants.size)
      const was = snap.ctx
      if (was && was.id !== ctx.id) stats.handovers++
      if (was && shallow(was, ctx)) return
      const target = was?.key !== ctx.key
      // a chip belongs to the page it was offered on
      if (target && snap.chip) {
        timers.clear(chipTimer)
        set({ ctx, chip: undefined })
      } else set({ ctx })
    },
    /** A page is gone (unmounted, or hidden behind another: React ends a hidden Activity's effects). Only its own. */
    release(id: string) {
      registrants.delete(id)
      if (snap.ctx?.id !== id) return
      stats.gaps++
      set({ ctx: undefined })
    },
    /** The quiet line in the status slot: where you were taken (with the way back), or why nothing happened. */
    say(text: string, back?: () => void, tone: Note['tone'] = 'move', label?: string) {
      timers.clear(noteTimer)
      set({ note: { text, back, at: Date.now(), tone, ...(label && back && { label }) } })
      noteTimer = timers.set(() => set({ note: undefined }), NOTE_MS)
    },
    clearNote,
    /** "Back": runs the way back once, and the note goes. */
    undo(): boolean {
      const b = snap.note?.back
      if (!b) return false
      clearNote()
      b()
      return true
    },
    offer(chip: Chip) {
      timers.clear(chipTimer)
      set({ chip })
      chipTimer = timers.set(() => set({ chip: undefined }), CHIP_MS)
    },
    clearChip,
    // ── per target ────────────────────────────────────────────────────────────────────────────────────────────────
    slice: (key: string) => slices.get(key),
    patch(key: string, p: Record<string, unknown>) {
      slices.set(key, { ...slices.get(key), ...p })
      sliceSubs.forEach((f) => f())
    },
    subscribeSlices(f: () => void) {
      sliceSubs.add(f)
      return () => void sliceSubs.delete(f)
    },
  }
}

/** The app's one dock store. */
export const dock = createDock<import('./context.ts').DockCtx>()
export const useDockSnapshot = () => useSyncExternalStore(dock.subscribe, dock.get, dock.get)

/** One field of a target's slice (the in-flight send, where its last words went…), as state: `[value, set]`. */
export function useSlice<T>(
  key: string,
  name: string,
): [T | undefined, (v: T | undefined | ((p: T | undefined) => T | undefined)) => void] {
  const v = useSyncExternalStore(
    dock.subscribeSlices,
    () => dock.slice(key)?.[name] as T | undefined,
    () => undefined,
  )
  const put = (n: T | undefined | ((p: T | undefined) => T | undefined)) => {
    const prev = dock.slice(key)?.[name] as T | undefined
    dock.patch(key, { [name]: typeof n === 'function' ? (n as (p: T | undefined) => T | undefined)(prev) : n })
  }
  return [v, put]
}
