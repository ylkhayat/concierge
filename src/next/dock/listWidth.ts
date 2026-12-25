// A page with a list column of its own (Plans: narrower than the shell's) says how wide it is, so what stands at the
// list's foot in the dock row (the agents' line) is as wide as the list above it and never runs into the pane beside.
// The width is the page's rule (plans/tracks.ts), said here; nothing is measured.
import { useEffect, useSyncExternalStore } from 'react'

let width: number | undefined
const subs = new Set<() => void>()
const set = (w: number | undefined) => {
  if (w === width) return
  width = w
  for (const f of subs) f()
}

/** The page's own list column, px (none: it has no list beside it, the shell's column stands). */
export function useSayListWidth(w: number | undefined) {
  useEffect(() => {
    set(w)
    return () => set(undefined)
  }, [w])
}

export const useListWidth = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => width,
  )
