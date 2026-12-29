// The map drawn whole in its field (Board.tsx): as it is laid out where that fits, scaled down until it does where it
// does not (a lane or a card open over the field's foot, a box with a great deal in it). Nothing pans or zooms it: a part
// is looked at by opening its box, and what does not belong on the map is a page beside it (boardPages.ts).
// What the view is, is view.ts, pure and tested. It is ONE transform on the map's own layer (`.xb-view`: a box that is
// scaled, so text is drawn sharp at every size, never a bitmap). It changes in one calm move, written straight to the
// element a frame at a time, and whoever draws over the field (the pointer) is told each frame.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { calm } from '../../lib.ts'
import type { Rect } from './board.ts'
import { between, fitOf, HOME, isHome, rectToMap, sameView, type View } from './view.ts'

/** The length of the move, the pages' own (--dur-slow). */
const MOVE_MS = 280

export type MapFit = {
  /** The view the map comes to rest at: what stands on the map (the pointer's bubble) is placed for it, never for a frame
   *  of the move. */
  view: View
  /** A rectangle of the page (`getBoundingClientRect`) in the map's own coordinates, as the map comes to rest. */
  pageToMap: (r: { left: number; top: number; width: number; height: number }) => Rect
}

export function useMapFit({
  stage,
  layer,
  bounds,
  size,
  laid,
  top,
  pad,
  ready,
  onView,
  measure,
}: {
  stage: RefObject<HTMLDivElement | null> // the field: cuts the map at its edges
  layer: RefObject<HTMLDivElement | null> // the map's layer inside it: what is scaled
  bounds: Rect | undefined // the box round everything drawn, in the map's coordinates
  size: { w: number; h: number } // the field as it is on screen now
  laid: { w: number; h: number } // the field the map was laid out for (the same, but for a lane open over its foot)
  top: number // the map's head lies over the field's first pixels
  pad: number
  ready: boolean // the map is drawn
  onView: (v: View) => void
  measure: () => DOMRect | undefined // the field on the page, read by the Board as it reads its size
}): MapFit {
  const cur = useRef<View>(HOME),
    raf = useRef(0),
    shown = useRef(false),
    told = useRef(onView),
    rest = useRef<View>(HOME)
  told.current = onView
  const field = { x: 0, y: top, w: size.w, h: Math.max(0, size.h - top) }
  // as laid out, unless the map is larger than the field it was laid out for, or than the field as it is now
  const made = fitOf(bounds, { x: 0, y: top, w: laid.w, h: Math.max(0, laid.h - top) })
  const whole = !bounds || bounds.y + bounds.h <= field.y + field.h
  const to = isHome(made) && whole ? HOME : fitOf(bounds, field, pad)
  rest.current = to
  const paint = (v: View) => {
    cur.current = v
    if (layer.current) layer.current.style.transform = isHome(v) ? '' : `translate(${v.x}px, ${v.y}px) scale(${v.k})`
    told.current(v)
  }
  useLayoutEffect(() => {
    if (!ready || !size.w || !bounds) return
    const from = cur.current,
      first = !shown.current
    shown.current = true
    cancelAnimationFrame(raf.current)
    if (first || calm() || sameView(from, to)) return paint(to)
    const t0 = performance.now()
    raf.current = requestAnimationFrame(function frame(now) {
      const t = Math.min(1, (now - t0) / MOVE_MS)
      paint(t < 1 ? between(from, to, 1 - (1 - t) ** 3) : to)
      if (t < 1) raf.current = requestAnimationFrame(frame)
    })
  }, [ready, to.x, to.y, to.k])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  return {
    view: to,
    pageToMap: (r) => {
      const s = stage.current,
        a = measure()
      if (!s || !a) return { x: 0, y: 0, w: 0, h: 0 }
      // (the page may be drawn larger or smaller than its pixels: Settings → Interface size)
      const z = s.offsetWidth ? a.width / s.offsetWidth || 1 : 1
      return rectToMap(rest.current, {
        x: (r.left - a.left) / z,
        y: (r.top - a.top) / z,
        w: r.width / z,
        h: r.height / z,
      })
    },
  }
}
