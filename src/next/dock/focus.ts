// When the dock takes the keyboard, and when it must not. Pure rules (focus.test.ts); ChatDock.tsx reads the page for the facts.
// The box is always ready to type: it takes the focus when the target, the mode or the tab changes and after a send, and any
// printable key typed on nothing (no field, no dialog) goes into it. The page's own single keys keep their meaning (j k g,
// the panes 1 2, x to stop …): they win over type-to-focus. Never over another field, a dialog, a popover, a tour.

import { SHORTCUTS, waysOf } from '../../design/shortcuts.ts'

/** Where the person is, in the registry's words: the place (its `page`), and whether an item is open there, a pull request or not. */
export type Spot = { page: string; item: boolean; pr: boolean }
/** The single keys that mean something at a spot, from the registry (design/shortcuts.ts): they are never typed. A chord
 *  counts by its first key. Writing in the box is not the page's: it is this box's own (`c`). */
export function pageKeys(at: Spot): ReadonlySet<string> {
  const live = Object.values(SHORTCUTS).filter(
    (s) =>
      // (the Inbox's own keys act on its rows, which stand still behind an open item: there they are letters)
      (s.where === 'everywhere' ||
        (s.where === 'list' && !(at.item && s.page === 'inbox')) ||
        (s.where === 'item' && at.item)) &&
      (!s.page || s.page === at.page || (s.page === 'pr' && at.pr)) &&
      !s.typing &&
      s.verb !== 'write',
  )
  return new Set(live.flatMap((s) => waysOf(s.keys).map((w) => w.split(' ')[0])).filter((k) => k.length === 1))
}
/** How long after `g` the next key is the chord's (g i, g w …), not a letter. */
export const CHORD_MS = 900

export type KeyFacts = {
  key: string
  mod: boolean // ctrl, meta or alt held
  typing: boolean // a field, a select or a contenteditable has the focus (the dock's own included)
  dialog: boolean // a modal is open
  popover: boolean // a popover or menu is open
  touring: boolean // a tour holds the keys
  owns: boolean // the focused control owns keys: a tab list, a listbox, a menu, a radio group, the board's keys
  filter: boolean // the page has its own filter field, which gets "/"
  sinceG: number // ms since a `g` was pressed (a chord is waiting)
  keys: ReadonlySet<string> // the page's own single keys (pageKeys)
}
export type KeyAction = 'focus' | 'type' | 'none'

/** `c` focuses without typing, where the page has no use of its own for it; "/" and any other printable key focus and land in the box; everything else is the page's. */
export function keyAction(f: KeyFacts): KeyAction {
  if (f.mod || f.typing || f.dialog || f.popover || f.touring || f.owns) return 'none'
  if (f.key.length !== 1 || f.key === ' ') return 'none' // Enter, arrows, Escape, Tab…; a space scrolls
  if (f.sinceG < CHORD_MS && f.key !== 'g') return 'none'
  if (f.key === '/') return f.filter ? 'none' : 'type'
  if (f.keys.has(f.key)) return 'none'
  if (f.key === 'c') return 'focus'
  return 'type'
}

export type Reason = 'target' | 'mode' | 'place' | 'sent' | 'closed' | 'mount'
export type FocusFacts = {
  active: 'dock' | 'field' | 'other' | 'none' // who has the focus: the dock's box, another field, some other element, nothing
  dialog: boolean
  popover: boolean
  touring: boolean
  coarse: boolean // a phone: the keyboard would open
  /** it is in a list worked with keys (the findings under the Board's map) */
  keyed?: boolean
}
/** Whether a change takes the focus into the box. */
export function takesFocus(why: Reason, f: FocusFacts): boolean {
  if (f.active === 'field') return false // another input, textarea, select or contenteditable: never taken from you
  if (f.dialog || f.popover || f.touring) return false
  if (f.keyed && (why === 'mode' || why === 'place')) return false // (a key that opens the Board on its list leaves it to the list)
  if (f.coarse) return f.active === 'dock' // on a phone only keep it where it is: navigating would open the keyboard
  return true
}

export type EscAction = 'close-menu' | 'close-card' | 'undo' | 'desk' | 'blur' | 'none'
/** Esc in the box: the menu first, then the assistant's card, then the "Moved to" note's Back, then from a focused agent the
 *  front desk (desk.ts), then leave (the draft stays: it is stored per target). */
export function escAction(f: {
  menu: boolean
  card?: boolean
  note: boolean
  focused: boolean
  /** an agent is focused and there is a front desk to go back to */
  agent?: boolean
}): EscAction {
  if (f.menu) return 'close-menu'
  if (f.card) return 'close-card'
  if (f.note) return 'undo'
  if (f.agent && f.focused) return 'desk'
  return f.focused ? 'blur' : 'none'
}

/** Where the page's list has the keyboard, not the box: the Inbox with nothing open is worked with bare keys (its row's
 *  Enter, E, H …), so arriving there takes no focus. A letter it has no use for, `c` and a click still go to the box. */
const LIST_HAS_KEYS = 'app:inbox'

/** What changed between two renders of the dock, as the reason to take the focus (the first that applies). */
export function changeOf(
  was: { key: string; mode: string; place: string } | undefined,
  now: { key: string; mode: string; place: string },
): Reason | undefined {
  if (now.key === LIST_HAS_KEYS) return undefined
  if (!was) return 'mount'
  if (was.key !== now.key) return 'target'
  if (was.mode !== now.mode) return 'mode'
  if (was.place !== now.place) return 'place'
  return undefined
}

/** The distance to lift the dock above a phone's keyboard (visualViewport): what the layout viewport has below the visual. */
export const liftOf = (inner: number, vv: { height: number; offsetTop: number } | undefined): number =>
  vv ? Math.max(0, Math.round(inner - vv.height - vv.offsetTop)) : 0
