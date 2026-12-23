// Focus: the pane on screen has the room. The shell's grid gives the list's track to the page and its labelled sidebar
// falls back to the icon rail (shell/shell.css, `.shell[data-focus]`); the page folds what stands beside the pane
// (work.css, `.work[data-focus]`). Nothing is measured: one attribute on the shell, one on the page, read by CSS.
//
// A pane says whether it wants the room: the Board does by default, the reading panes (Activity, Check, …) do not.
// The control in the page's head, and its key, turn it on or off for the kind of pane on screen, and that choice is
// kept in this browser (`pane-focus:<kind>`), so a person who wants the list beside the Board keeps it.
// The page that is open says which kind of pane it shows (WorkLayout); the shell reads whether that kind is in focus.
// The first answer is read from the URL (the pane a link opens), so a page that opens on its Board is drawn in focus
// from its first frame and nothing moves when the page itself lands.
import { useSyncExternalStore } from 'react'
import { placeOf } from './slides.ts'

/** The kinds of pane that ask for the room unless told otherwise. */
const WANTS = new Set(['board'])
/** The key of the control (said in its tip; the page's keys answer it: WorkLayout.tsx). */
export const FOCUS_KEY = 'z'

const param = (k: string) => {
  try {
    return new URLSearchParams(location.search).get(k) ?? undefined
  } catch {
    return undefined // (no window: a test)
  }
}
/** Whether a kind of pane is in focus: the choice kept for it, else what the pane asks for. `?panefocus=on|off` on a
 *  link says it for that visit (a capture of either state; nothing is kept). */
export function wantsFocus(kind: string, kept?: string | null, said?: string): boolean {
  if (said === 'on' || said === 'off') return said === 'on'
  if (kept === 'on' || kept === 'off') return kept === 'on'
  return WANTS.has(kind)
}
const keyOf = (kind: string) => `pane-focus:${kind}`
const keptOf = (kind: string) => {
  try {
    return localStorage.getItem(keyOf(kind))
  } catch {
    return null // (a private window: the pane's own answer)
  }
}

// the kind of pane on screen, as the open page last said it; before any page has: the pane the URL names
// (an old link's names for the Board, `explain` and the rest, are the Board here too: the page would say so only once
// it has loaded, and the shell would have drawn its first frame out of focus and then moved)
const first = param('pane') ?? param('tpane') ?? param('tab')
let kind: string = placeOf(first, []).slide === 'board' ? 'board' : (first ?? 'activity')
let said = param('panefocus')
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
const sub = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
const on = () => wantsFocus(kind, keptOf(kind), said)

export const paneFocus = {
  /** The page says which kind of pane is on screen (a tab was pressed, a page was opened). */
  show(k: string) {
    if (k === kind) return
    kind = k
    tell()
  },
  /** The control or its key: the other state, kept for this kind of pane. */
  toggle() {
    const next = !on()
    said = undefined
    try {
      localStorage.setItem(keyOf(kind), next ? 'on' : 'off')
    } catch {
      /* a private window: for this visit */
      said = next ? 'on' : 'off'
    }
    tell()
  },
  on,
}

/** Whether the pane on screen is in focus, kept as it changes. */
export const usePaneFocus = (): boolean => useSyncExternalStore(sub, on)
