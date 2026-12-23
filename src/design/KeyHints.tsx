// Hold ⌘ (Mac) or Ctrl alone for a moment and every visible control that has a shortcut shows it, as a small badge on its
// corner. One listener for the app, mounted once by the new shell. The badges are one overlay in the top layer with
// pointer-events none, placed by measuring the controls once when they show: nothing on the page moves. They go when the
// modifier is released, on any other key, a press, a scroll, a resize, and whenever the release may not be heard: the
// window loses the focus (⌘ Tab), the page is hidden, or the pointer moves with the modifier no longer down. Purely visual:
// no key is taken, so the browser's own ⌘ combos still work. `demo` (the kit's gallery): shown at once and kept.
import { useEffect, useRef, useState } from 'react'
import { Kbd } from './Kbd.tsx'
import { onMac } from './keys.ts'
import { apart, badgeSpot, isHoldKey, registered, type Spot } from './hints.ts'

const HOLD = 350 // ms of the modifier alone before the badges show

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number }
/** A control's box as far as it is in view: cut by every ancestor that scrolls or clips, so a control half under the edge
 *  of its list gets its badge inside the list, and one scrolled out of it gets none. */
function clipped(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect()
  let { left, top, right, bottom } = r
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const o = getComputedStyle(p)
    if (o.overflowX === 'visible' && o.overflowY === 'visible') continue
    const c = p.getBoundingClientRect()
    if (o.overflowX !== 'visible') ((left = Math.max(left, c.left)), (right = Math.min(right, c.right)))
    if (o.overflowY !== 'visible') ((top = Math.max(top, c.top)), (bottom = Math.min(bottom, c.bottom)))
  }
  const width = right - left,
    height = bottom - top
  // (less than half of it in view: it is not there to be pressed)
  if (width < 1 || height < 1 || width * height < (r.width * r.height) / 2) return null
  return { left, top, right, bottom, width, height }
}

export function KeyHints({
  demo,
}: {
  /** the kit's gallery: the badges of the controls inside this selector, shown at once and kept (no key is held there) */
  demo?: string
} = {}) {
  const box = useRef<HTMLDivElement>(null)
  const [spots, setSpots] = useState<Spot[]>([])
  useEffect(() => {
    const mac = onMac()
    let timer: ReturnType<typeof setTimeout> | undefined,
      clear: ReturnType<typeof setTimeout> | undefined,
      on = false
    const keyed: HTMLElement[] = []
    const show = () => {
      if (!demo && (!document.hasFocus() || document.hidden)) return
      const win = { width: innerWidth, height: innerHeight }
      const seen: Spot[] = []
      for (const { el, keys, rows } of registered()) {
        if (!el.isConnected || el.closest('[inert]') || (el as HTMLButtonElement).disabled) continue
        if (demo && !el.closest(demo)) continue
        // (not drawn: hidden by a rule, by its pane, or in a popover that is closed)
        if (!el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })) continue
        const r = clipped(el)
        if (!r) continue
        // a control that holds several places: their names and keys in a small list beside it, level with it
        if (rows) {
          if (rows.length && r.width > 0)
            seen.push({
              keys: '',
              rows,
              left: Math.round(r.right + 6),
              top: Math.round(Math.max(4, Math.min(r.top, win.height - rows.length * 22 - 16))),
            })
          continue
        }
        const spot = badgeSpot(r, win, keys)
        if (!spot) continue
        // covered by something else (a dialog, a menu, a panel scrolled under): its badge would point at nothing
        const hit = document.elementFromPoint(
          Math.min(Math.max(r.left + r.width / 2, 0), win.width - 1),
          Math.min(Math.max(r.top + r.height / 2, 0), win.height - 1),
        )
        if (!hit || !(el.contains(hit) || hit.contains(el))) continue
        seen.push(spot)
        // a badge over a rail item's name stands in for it: the name steps back while the key shows (recipes.css)
        if (spot.centred) {
          el.dataset.keyed = ''
          keyed.push(el)
        }
      }
      if (!seen.length) return
      clearTimeout(clear)
      on = true
      // the page may be zoomed (main.tsx): a control's box is measured in the window's pixels, the badges are laid out in
      // the page's, so without this every badge lands lower and further right than what it names
      const z = Number(document.documentElement.style.zoom) || 1
      setSpots(apart(seen).map((x) => ({ ...x, left: Math.round(x.left / z), top: Math.round(x.top / z) })))
      // (the sidebar says its keys in its own rows: recipes.css shows them while this is set)
      document.documentElement.dataset.keysHeld = ''
      requestAnimationFrame(() => {
        if (on)
          try {
            box.current?.showPopover()
          } catch {
            /* gone */
          }
      })
    }
    const hide = () => {
      clearTimeout(timer)
      timer = undefined
      for (const el of keyed.splice(0)) delete el.dataset.keyed
      delete document.documentElement.dataset.keysHeld
      if (!on) return
      on = false
      try {
        if (box.current?.matches(':popover-open')) box.current.hidePopover()
      } catch {
        /* already closed */
      }
      clear = setTimeout(() => setSpots([]), 250)
    }
    const down = (e: KeyboardEvent) => {
      if (!isHoldKey(e, mac)) {
        hide()
        return
      }
      if (e.repeat || timer || on) return
      timer = setTimeout(() => {
        timer = undefined
        show()
      }, HOLD)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Meta' || e.key === 'Control') hide()
    }
    // the release was not heard (the system took the key): the pointer's next move says the modifier is up
    const move = (e: PointerEvent) => {
      if ((on || timer) && !(mac ? e.metaKey : e.ctrlKey)) hide()
    }
    const gone = () => {
      if (document.hidden) hide()
    }
    if (demo) {
      // (drawn once the page has settled, and again when the window changes)
      const t = setTimeout(show, 300)
      const again = () => {
        hide()
        setTimeout(show, 300)
      }
      addEventListener('resize', again)
      return () => {
        clearTimeout(t)
        removeEventListener('resize', again)
        hide()
      }
    }
    const ends: [EventTarget, string, EventListener, boolean?][] = [
      [window, 'keydown', down as EventListener, true],
      [window, 'keyup', up as EventListener, true],
      [window, 'blur', hide],
      [window, 'pagehide', hide],
      [window, 'resize', hide],
      [window, 'scroll', hide, true],
      [window, 'wheel', hide],
      [window, 'pointerdown', hide, true],
      [window, 'pointermove', move as EventListener, true],
      [window, 'contextmenu', hide, true],
      [document, 'visibilitychange', gone],
    ]
    for (const [t, name, fn, capture] of ends) t.addEventListener(name, fn, { capture, passive: true })
    return () => {
      hide()
      clearTimeout(clear)
      for (const [t, name, fn, capture] of ends) t.removeEventListener(name, fn, { capture })
    }
  }, [demo])
  return (
    <div ref={box} popover="manual" aria-hidden data-noshift className="key-hints">
      {spots.map((s, i) =>
        s.rows ? (
          <ul key={i} className="key-legend" style={{ left: s.left, top: s.top }}>
            {s.rows.map(([keys, name]) => (
              <li key={keys}>
                <span>{name}</span>
                <Kbd keys={keys} />
              </li>
            ))}
          </ul>
        ) : (
          <Kbd
            key={i}
            keys={s.keys}
            style={{ left: s.left, top: s.top, translate: s.centred ? '-50% -50%' : '-100% -50%' }}
          />
        ),
      )}
    </div>
  )
}
