// The four arrangements of the new design, by the width of the box a page is in (never the window, never the device):
// narrow under 700, mid, wide from 1100, ultra from 1700. One table for JS; the same three numbers are the theme's
// --container-mid / -wide / -ultra (tokens.css), so `@wide:` in markup and `@container stage (min-width: 1100px)` in a
// CSS file mean the same thing (bands.test.ts holds the two together).
//
// Prefer CSS: a container query needs no script and never draws one shape before another. Use `useBand` only for what
// CSS cannot decide (which component to mount: a sheet in place of a pane, a different graph layout).
import { useLayoutEffect, useState } from 'react'

export const BANDS = { mid: 700, wide: 1100, ultra: 1700 } as const
export type Band = 'narrow' | 'mid' | 'wide' | 'ultra'
export const BAND_ORDER: Band[] = ['narrow', 'mid', 'wide', 'ultra']

export const bandOf = (width: number): Band =>
  width < BANDS.mid ? 'narrow' : width < BANDS.wide ? 'mid' : width < BANDS.ultra ? 'wide' : 'ultra'

/** `a` is at least `b`: atLeast(band, 'wide') is true at wide and ultra. */
export const atLeast = (a: Band, b: Band) => BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b)

/** The band of a box, read from the box itself and kept as it is resized. `undefined` until measured (before the
 *  first paint: a layout effect), so a page never draws one arrangement and then another. Also written on the box as
 *  `data-band`, for a rule that cannot be a container query. */
export function useBand(box: { current: HTMLElement | null }): Band | undefined {
  const [band, setBand] = useState<Band>()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => {
      const now = bandOf(el.clientWidth)
      el.dataset.band = now
      setBand(now)
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [box])
  return band
}
