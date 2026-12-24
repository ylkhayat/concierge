// Focus: the pane on screen has the room. The shell's grid gives the list's track to the page and its labelled sidebar
// falls back to the icon rail (shell/shell.css, `.shell[data-focus]`); the page folds what stands beside the pane
// (work.css, `.work[data-focus]`). Nothing is measured: one attribute on the shell, one on the page, read by CSS.
//
// Focus is ONE choice for the work page, whatever pane is on screen: no pane takes the room by itself. A press on a
// tab (Activity, Board) never changes the frame: the list, the sidebar and the page's head stay where they are. The
// control in the page's head, and its key, turn it on or off, and that choice is kept in this browser (`pane-focus`),
// for every pane alike.
// The first answer is read before the first frame (the kept choice, or `?panefocus=` on a link), so nothing moves when
// the page itself lands.
import { useSyncExternalStore } from 'react'

/** The key of the control (said in its tip; the page's keys answer it: WorkLayout.tsx). */
export const FOCUS_KEY = 'z'

const param = (k: string) => {
  try {
    return new URLSearchParams(location.search).get(k) ?? undefined
  } catch {
    return undefined // (no window: a test)
  }
}
/** Whether the work page is in focus: the choice kept, else not. `?panefocus=on|off` on a link says it for that visit
 *  (a capture of either state; nothing is kept). */
export function wantsFocus(kept?: string | null, said?: string): boolean {
  if (said === 'on' || said === 'off') return said === 'on'
  return kept === 'on'
}
const KEY = 'pane-focus'
const keptOf = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null // (a private window: out of focus)
  }
}

let said = param('panefocus')
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
const sub = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
const on = () => wantsFocus(keptOf(), said)

export const paneFocus = {
  /** The control or its key: the other state, kept. */
  toggle() {
    const next = !on()
    said = undefined
    try {
      localStorage.setItem(KEY, next ? 'on' : 'off')
    } catch {
      /* a private window: for this visit */
      said = next ? 'on' : 'off'
    }
    tell()
  },
  on,
}

/** Whether the work page is in focus, kept as it changes. */
export const usePaneFocus = (): boolean => useSyncExternalStore(sub, on)
