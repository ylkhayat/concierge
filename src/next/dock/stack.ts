// The one vertical stack above the dock's box: the assistant's card (an overlay on the dock row) and the Board's ask strip (the
// lane at the foot of the board pane) want the same strip of the page. Order is fixed, card nearest the box, strip below it in
// reading order; they never overlap: when both are asked for, the NEWER one shows whole and the older folds to its one line.
// Pure (stack.test.ts) plus a tiny store the two sides write to and read from. The status / "Moved to" note lives in the dock's
// own header row and is not part of this: it has its own reserved slot.
import { useSyncExternalStore } from 'react'

export type Layer = 'card' | 'strip'
export type Form = 'off' | 'full' | 'line'
/** `since`: when each layer was asked for (ms); undefined when it is not wanted. */
export type Wants = { card?: number; strip?: number }
export type Shown = { card: Form; strip: Form }

export function stackOf(w: Wants): Shown {
  const c = w.card !== undefined,
    s = w.strip !== undefined
  if (c && s) {
    const cardNewer = w.card! >= w.strip!
    return { card: cardNewer ? 'full' : 'line', strip: cardNewer ? 'line' : 'full' }
  }
  return { card: c ? 'full' : 'off', strip: s ? 'full' : 'off' }
}

export function createStack() {
  let wants: Wants = {},
    shown: Shown = stackOf(wants),
    height = 0
  const subs = new Set<() => void>()
  const emit = () => subs.forEach((f) => f())
  return {
    get: () => shown,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    /** A layer wants to show (since = when it was asked for, kept while it stays wanted) or no longer does. */
    want(layer: Layer, since: number | undefined) {
      if (wants[layer] === since) return
      wants = { ...wants, [layer]: since }
      const next = stackOf(wants)
      if (next.card !== shown.card || next.strip !== shown.strip) {
        shown = next
        emit()
      }
    },
    /** How tall the strip is now, for the card to stand above it. */
    getHeight: () => height,
    setHeight(h: number) {
      if (h === height) return
      height = h
      emit()
    },
  }
}
export const stack = createStack()
export const useStackShown = () => useSyncExternalStore(stack.subscribe, stack.get, stack.get)
