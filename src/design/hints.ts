// The keys of the controls on screen, for the badges that show while ⌘ / Ctrl is held (KeyHints.tsx). A control that
// is given `keys` (Tip, Button) registers itself here, so a control needs no second prop. Pure helpers, tested beside.
import { parseAlternatives, parseKeys } from './keys.ts'

/** `rows`: a legend instead of one badge, for a control that holds several places (the rail's More): each name with its keys */
type Entry = { el: HTMLElement; keys: string; rows?: [string, string][] }
const entries = new Set<Entry>()

/** Registers a control and its shortcut; returns the way to take it off again. */
export function addHint(el: HTMLElement, keys: string) {
  const e = { el, keys }
  entries.add(e)
  return () => {
    entries.delete(e)
  }
}
/** Registers a control that stands for several shortcuts: while the modifier is held, they are listed beside it. */
export function addLegend(el: HTMLElement, rows: [string, string][]) {
  const e = { el, keys: '', rows }
  entries.add(e)
  return () => {
    entries.delete(e)
  }
}
export const registered = () => [...entries]

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number }
export type Spot = { left: number; top: number; keys: string; centred?: boolean; rows?: [string, string][] }

/** How wide the badge is, about: a cap is 20px, the gaps between them 2–6. Enough to keep it on screen. */
export const badgeWidth = (keys: string) =>
  parseAlternatives(keys).reduce(
    (w, a) =>
      w +
      parseKeys(a, true).reduce(
        (n, c) => n + c.reduce((m, k) => m + Math.max(20, 8 * k.label.length + 8) + 2, 0) + 4,
        0,
      ) +
      8,
    0,
  )

/** Where a control's badge goes, or null when it should have none: nothing to see (no size, or less than half of it
 *  inside the window). The badge straddles the control's bottom-right corner (the top-left is where counts and dots sit), kept inside the window. Pure. */
export function badgeSpot(r: Rect, win: { width: number; height: number }, keys: string): Spot | null {
  if (r.width < 1 || r.height < 1) return null
  const w = Math.max(0, Math.min(r.right, win.width) - Math.max(r.left, 0)),
    h = Math.max(0, Math.min(r.bottom, win.height) - Math.max(r.top, 0))
  if (w * h < (r.width * r.height) / 2) return null
  const bw = badgeWidth(keys)
  // a tall, narrow control (a rail item: icon over its word): the badge takes the word's place, centred, so it covers
  // neither the icon nor the item under it
  if (r.height >= 44 && r.width <= 96)
    return {
      keys,
      centred: true,
      left: Math.round(r.left + r.width / 2),
      top: Math.round(Math.min(r.bottom - 13, win.height - 12)),
    }
  // the badge's right edge sits a little past the control's, its middle on the control's bottom edge
  return {
    keys,
    left: Math.round(Math.max(bw + 2, Math.min(r.right + 2, win.width - 2))),
    top: Math.round(Math.max(12, Math.min(r.bottom - 2, win.height - 12))),
  }
}

/** Is this key event the modifier of the platform pressed alone? (⌘ on a Mac, Ctrl elsewhere.) */
export const isHoldKey = (
  e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
) => e.key === (mac ? 'Meta' : 'Control') && !e.altKey && !e.shiftKey && (mac ? !e.ctrlKey : !e.metaKey)
