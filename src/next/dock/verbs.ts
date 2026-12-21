// A page's own words in the dock, where no agent has the box (a list with nothing open, Skills…): what plain words do there,
// what the empty box says, and its suggestions (rows of the slash list, under "Here", that fill the box). The box itself never
// changes: only its placeholder and the rows of the list it already has. A page declares them with useDockVerbs (the page on
// screen: a hidden or gone page gives them up); the dock asks `words` after `?`, the slash moves, Conductor and the router's
// tier 0 have had their turn, before the assistant. Skills is the first page with its own (components/skillHealth/chat.ts).
import { useLayoutEffect } from 'react'
import type { Submit } from './hooks.ts'

export type Suggest = { id: string; label: string; hint?: string; fill: string; group?: string } // (group: "Here" unless said)
export type Verbs = {
  /** the shell place they are for (ShellNav.dest): never heard on another */
  dest: string
  placeholder?: string
  suggest?: Suggest[]
  /** the page's own slash commands, tried before the moves: take them, or leave them (undefined) */
  command?: (text: string) => Submit | undefined
  /** plain words (no `/`, no `?`): take them (a Submit), or leave them to the assistant (undefined) */
  words?: (text: string) => Submit | undefined
}

let now: Verbs | undefined
let seen = '' // what the box shows of them: a page's new closures alone tell nobody
const subs = new Set<() => void>()
const face = (v?: Verbs) => JSON.stringify(v ? [v.dest, v.placeholder, v.suggest] : null)
export const dockVerbs = {
  get: () => now,
  subscribe(f: () => void) {
    subs.add(f)
    return () => void subs.delete(f)
  },
  publish(v: Verbs | undefined) {
    now = v
    const f = face(v)
    if (f === seen) return
    seen = f
    for (const s of subs) s()
  },
  release(dest: string) {
    if (now?.dest === dest) dockVerbs.publish(undefined)
  },
}

/** The verbs of the dock where you are: a page's own, only on its place and only while no agent has the box. */
export const verbsHere = (v: Verbs | undefined, o: { dest: string; agent: boolean }) =>
  v && !o.agent && v.dest === o.dest ? v : undefined

/** A page's say in the dock's words: published on every commit (the store tells only when the face changes). */
export function useDockVerbs(v: Verbs | undefined) {
  useLayoutEffect(() => void (v && dockVerbs.publish(v)))
  const dest = v?.dest
  useLayoutEffect(() => () => (dest ? dockVerbs.release(dest) : undefined), [dest])
}
