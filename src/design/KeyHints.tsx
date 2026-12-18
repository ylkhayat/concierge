// Hold ⌘ (Mac) or Ctrl alone for a moment and every visible control that has a shortcut shows it, as a small badge on its
// corner. One listener for the app, mounted once by the new shell. The badges are one overlay in the top layer with
// pointer-events none, placed by measuring the controls once when they show: nothing on the page moves. Released, any other
// key, blur or a scroll fades them out. Purely visual: no key is taken, so the browser's own ⌘ combos still work.
import { useEffect, useRef, useState } from 'react'
import { Kbd, nextOn } from './Kbd.tsx'
import { onMac } from './keys.ts'
import { badgeSpot, isHoldKey, registered, type Spot } from './hints.ts'

const HOLD = 350 // ms of the modifier alone before the badges show

export function KeyHints() {
  const box = useRef<HTMLDivElement>(null)
  const [spots, setSpots] = useState<Spot[]>([])
  useEffect(() => {
    if (!nextOn()) return
    const mac = onMac()
    let timer: ReturnType<typeof setTimeout> | undefined,
      clear: ReturnType<typeof setTimeout> | undefined,
      on = false
    const keyed: HTMLElement[] = []
    const show = () => {
      if (!document.hasFocus()) return
      const win = { width: innerWidth, height: innerHeight }
      const seen: Spot[] = []
      for (const { el, keys, rows } of registered()) {
        if (!el.isConnected || el.closest('[inert]') || (el as HTMLButtonElement).disabled) continue
        const r = el.getBoundingClientRect()
        // a control that holds several places: their names and keys in a small list beside it, level with it
        if (rows) {
          if (rows.length && r.width > 0)
            seen.push({
              keys: '',
              rows,
              left: Math.round(r.right + 6),
              top: Math.round(Math.min(r.top, win.height - rows.length * 22 - 16)),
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
      setSpots(seen.map((x) => ({ ...x, left: Math.round(x.left / z), top: Math.round(x.top / z) })))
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
    addEventListener('keydown', down, true)
    addEventListener('keyup', up, true)
    addEventListener('blur', hide)
    addEventListener('scroll', hide, true)
    addEventListener('wheel', hide, { passive: true })
    addEventListener('pointerdown', hide, true)
    return () => {
      hide()
      clearTimeout(clear)
      removeEventListener('keydown', down, true)
      removeEventListener('keyup', up, true)
      removeEventListener('blur', hide)
      removeEventListener('scroll', hide, true)
      removeEventListener('wheel', hide)
      removeEventListener('pointerdown', hide, true)
    }
  }, [])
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
