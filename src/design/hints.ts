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

/** How wide the badge is, about: its letters at 7px each, 2px between the keys, 4px at each end. Enough to keep it on
 *  screen and off its neighbours. */
export const badgeWidth = (keys: string) =>
  parseAlternatives(keys).reduce(
    (w, a, i) =>
      w +
      (i ? 10 : 0) +
      parseKeys(a, true)
        .flat()
        .reduce((n, k, j) => n + (j ? 2 : 0) + Math.max(8, 7 * k.label.length), 0),
    8,
  )
export const BADGE_H = 16

/** Where a control's badge goes, or null when it should have none: nothing to see (no size, or less than half of it
 *  inside the window). `left` is the badge's right edge and `top` its middle (`centred`: `left` is its middle too). The
 *  badge is a small tag that covers as little of its control, and of what stands beside it, as it can:
 *    a rail item (icon over its word)   in the word's place, centred
 *    an icon button                     centred on its bottom edge, so the icon stays in view
 *    a row (wide and low)               inside it, at its right end, on its middle
 *    a button, a tab                    on its bottom-right corner, at most 8px past it
 *  and always wholly inside the window. Pure. */
export function badgeSpot(r: Rect, win: { width: number; height: number }, keys: string): Spot | null {
  if (r.width < 1 || r.height < 1) return null
  const w = Math.max(0, Math.min(r.right, win.width) - Math.max(r.left, 0)),
    h = Math.max(0, Math.min(r.bottom, win.height) - Math.max(r.top, 0))
  if (w * h < (r.width * r.height) / 2) return null
  const bw = badgeWidth(keys),
    half = BADGE_H / 2
  const y = (v: number) => Math.round(Math.max(half + 2, Math.min(v, win.height - half - 2)))
  const mid = (v: number) => Math.round(Math.max(bw / 2 + 2, Math.min(v, win.width - bw / 2 - 2)))
  const end = (v: number) => Math.round(Math.max(bw + 2, Math.min(v, win.width - 2)))
  if (r.height >= 44 && r.width <= 96)
    return { keys, centred: true, left: mid(r.left + r.width / 2), top: y(r.bottom - 13) }
  // (a low control's words reach nearer its foot: the badge hangs a little lower there, clear of them)
  const foot = r.height >= 28 ? r.bottom - 2 : r.bottom + 2
  if (r.width <= 40) return { keys, centred: true, left: mid(r.left + r.width / 2), top: y(foot) }
  if (r.width >= 160 && r.height <= 40) return { keys, left: end(r.right - 6), top: y(r.top + r.height / 2) }
  // (half over the corner, at most 8px past it: off the control's last letters, and short of what stands beside it)
  return { keys, left: end(r.right + Math.min(bw / 2, 8)), top: y(foot) }
}

/** The box a badge takes on screen. */
export const boxOf = (s: Spot) => {
  const bw = badgeWidth(s.keys)
  const left = s.centred ? s.left - bw / 2 : s.left - bw
  return { left, right: left + bw, top: s.top - BADGE_H / 2, bottom: s.top + BADGE_H / 2 }
}
/** Badges never lie over each other: one that would is moved up clear of the one already placed, and left out where that
 *  takes it off the window. In the order given (the order the controls registered). Pure. */
export function apart(spots: Spot[]): Spot[] {
  const out: Spot[] = []
  for (const s of spots) {
    if (s.rows) {
      out.push(s)
      continue
    }
    let at = s
    for (let n = 0; n < 4; n++) {
      const b = boxOf(at)
      const hit = out.find((o) => {
        if (o.rows) return false
        const x = boxOf(o)
        return b.left < x.right + 2 && x.left < b.right + 2 && b.top < x.bottom + 2 && x.top < b.bottom + 2
      })
      if (!hit) break
      at = { ...at, top: boxOf(hit).top - 2 - BADGE_H / 2 }
    }
    if (boxOf(at).top >= 2) out.push(at)
  }
  return out
}

/** Is this key event the modifier of the platform pressed alone? (⌘ on a Mac, Ctrl elsewhere.) */
export const isHoldKey = (
  e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  mac: boolean,
) => e.key === (mac ? 'Meta' : 'Control') && !e.altKey && !e.shiftKey && (mac ? !e.ctrlKey : !e.metaKey)
