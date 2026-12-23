// The Board moved and scaled like any map (Board.tsx): drag the empty field to pan, two fingers on a trackpad (the
// wheel) pan, a pinch or ctrl/cmd + wheel zooms toward the pointer, a double click on the empty field fits.
//
// The gestures are d3-zoom's, the library React Flow (already here for the design Board and the plan board) is built
// on: the wheel's units, the drag that does not become a click, two fingers on a touch screen. What the view may be
// (where it opens, how far it goes, what a scale keeps still) is view.ts, pure and tested. The view is ONE transform
// on the map's own layer (`.xb-view`: a box that is scaled, so text is drawn sharp at every size, never a bitmap) and
// three properties on the Board for its dotted ground, which moves and scales with it. A gesture writes them straight
// to the elements, a frame at a time; React hears of the view when it comes to rest.
// What goes somewhere by itself (the fit, a box brought into view, the agent's next place, a guide's step) is ONE
// camera: a follower (cursor/follow.ts) on the map point at the field's middle and the scale. A new place while it is
// under way bends it from where it is and how fast it goes, never a restart from rest; a far trip zooms out, travels
// and zooms in (view.ts tripScale); your own hand on the map stops it at once and is told to whoever was moving it
// (`onTake`). It does not take away a pan or zoom you made a moment ago.
import { select } from 'd3-selection'
import { zoom, zoomIdentity, type D3ZoomEvent, type ZoomBehavior, type ZoomTransform } from 'd3-zoom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { onMac } from '../../design/keys.ts'
import { calm, param } from '../../lib.ts'
import { coast, follow, follower, paceOf, type Follower } from '../cursor/follow.ts'
import type { Rect } from './board.ts'
import {
  camOf,
  clampView,
  fitOf,
  frameOf,
  GIVE_WAY_MS,
  HOME,
  inView,
  isHome,
  K_MAX,
  K_STEP,
  minScale,
  rectToMap,
  revealOf,
  sameView,
  tripScale,
  viewOfCam,
  viewOfParam,
  zoomAt,
  type View,
} from './view.ts'

/** What is not the empty field: a box, a control, the map's head, the agent's own box. A press there is its own. */
const NOT_GROUND =
  '[data-id], button, a, input, textarea, select, summary, [role=menu], [role=tab], .xb-maphead, .xb-box, .xb-link-hit'
const onGround = (t: EventTarget | null) => t instanceof Element && !t.closest(NOT_GROUND)
/** Something under the pointer scrolls by itself that way (a long answer in the agent's box): the wheel is its own. */
function scrollsUnder(t: EventTarget | null, stage: HTMLElement, dx: number, dy: number): boolean {
  for (let el = t instanceof Element ? t : null; el && el !== stage; el = el.parentElement) {
    const s = getComputedStyle(el)
    if (Math.abs(dy) >= Math.abs(dx) && /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1)
      return true
    if (Math.abs(dx) > Math.abs(dy) && /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1)
      return true
  }
  return false
}

export type BoardView = {
  /** The view as it is drawn now (mid-gesture too). */
  now: () => View
  /** The view at rest: a render that draws from it (the controls, what is measured on the page) reads this. */
  rest: View
  /** The smallest scale this map goes to. */
  min: number
  zoomBy: (factor: number) => void
  panBy: (dx: number, dy: number) => void
  /** The whole map in the field: 100% where it fits, smaller where it does not. */
  fit: () => void
  /** A box of the map brought into view by the least move. `agent`: it is the agent that needs it, so a pan or zoom
   *  of yours made a moment ago stays. */
  reveal: (r: Rect, o?: { agent?: boolean }) => void
  /** Back to where the map opens, for the agent's tour (`agent`: as above). */
  home: (o?: { agent?: boolean }) => void
  /** A rectangle of the page (`getBoundingClientRect`) in the map's own coordinates. */
  pageToMap: (r: { left: number; top: number; width: number; height: number }) => Rect
  /** A guide's step: the box brought comfortably inside the field (view.ts frameOf), `foot` pixels of the field's end
   *  being under something (the chat box). Called again while under way, the camera bends to the new place. */
  frame: (r: Rect, o?: { foot?: number }) => void
  /** Where a rectangle of the page will be once the camera is at rest (itself, when the camera is). */
  ahead: (r: PageRect) => PageRect
  /** Whoever moved the camera lets it go: it comes to rest a little ahead of where it is, without turning back. */
  settle: () => void
  moving: () => boolean
  /** The pace of the move under way (a guide's pointer and the camera go as one). */
  pace: (p: number) => void
}
type PageRect = { left: number; top: number; width: number; height: number }
/** The scale as the camera follows it: its logarithm (a zoom reads evenly), in units a pixel's nearness fits. */
const Z = 400
/** The pace of your own controls (+, -, the arrows, Fit): there in a third of a second. */
const OWN = 24

export function useBoardView({
  stage,
  layer,
  ground,
  bounds,
  size,
  laid,
  top,
  pad,
  resetKey,
  ready,
  onView,
  onTake,
  measure,
}: {
  stage: RefObject<HTMLDivElement | null> // the field: takes the gestures, clips the map
  layer: RefObject<HTMLDivElement | null> // the map's layer inside it: what is moved and scaled
  ground: RefObject<HTMLDivElement | null> // the Board, whose dotted ground follows
  bounds: Rect | undefined // the box round everything drawn, in the map's coordinates
  size: { w: number; h: number } // the field as it is on screen now
  laid: { w: number; h: number } // the field the map was laid out for (the same, but for a lane open over its foot)
  top: number // the map's head lies over the field's first pixels
  pad: number
  resetKey: string // another item, or a step into a part of the map: the map opens anew
  ready: boolean // the map is drawn
  onView: (v: View) => void // every frame of a move: what is drawn in the field's own pixels follows (the pointer)
  onTake?: () => void // your own hand moved or scaled the map (a drag, the wheel, a pinch, its controls)
  measure: () => DOMRect | undefined // the field on the page, read by the Board when a gesture or a conversion needs it
}): BoardView {
  const cur = useRef<View>(HOME)
  const [rest, setRest] = useState<View>(HOME)
  const touched = useRef(0) // when you last moved or scaled it yourself
  const zb = useRef<ZoomBehavior<HTMLDivElement, unknown>>(undefined)
  const raf = useRef(0)
  const field = useMemo<Rect>(() => ({ x: 0, y: top, w: size.w, h: Math.max(0, size.h - top) }), [size.w, size.h, top])
  // where it opens: as laid out, unless the map is larger than the field it was laid out for (then fitted to the field)
  // and the whole map stands in the field as it is now (a panel open over the field's foot makes the field shorter)
  const opens = (): View => {
    const { bounds, field, laid, top, pad } = live.current
    const made = fitOf(bounds, { x: 0, y: top, w: laid.w, h: Math.max(0, laid.h - top) })
    const whole = !bounds || bounds.y + bounds.h <= field.y + field.h
    return isHome(made) && whole ? HOME : fitOf(bounds, field, pad)
  }
  const moved = useRef(false) // you panned or zoomed it since it opened (Fit gives it back)
  const fitted = fitOf(bounds, field, pad)
  const min = minScale(fitted)
  const live = useRef({ bounds, field, laid, top, pad, min, onView, onTake, measure })
  live.current = { bounds, field, laid, top, pad, min, onView, onTake, measure }
  // the camera under way: what it follows with, where it ends, and whether it may zoom out on the way
  const flight = useRef<{ f: Follower; to: View; pace: number; far: boolean; last: number }>(undefined)

  // the page may be drawn larger or smaller than its pixels (Settings → Interface size): the pointer is in the
  // screen's pixels, the view in the page's. The Board measures its own field (`measure`), as it does for its layout
  const scaleOf = () => {
    const s = stage.current,
      r = s && live.current.measure()
    return s && r && s.offsetWidth ? r.width / s.offsetWidth || 1 : 1
  }
  const d3Of = (v: View, z = scaleOf()): ZoomTransform => zoomIdentity.translate(v.x * z, v.y * z).scale(v.k)
  const viewOf = (t: ZoomTransform, z = scaleOf()): View => ({ x: t.x / z, y: t.y / z, k: t.k })

  const paint = (v: View) => {
    cur.current = v
    const l = layer.current,
      g = ground.current,
      s = stage.current
    const home = isHome(v)
    if (l) l.style.transform = home ? '' : `translate(${v.x}px, ${v.y}px) scale(${v.k})`
    if (g && s) {
      // (the ground is the Board's own floor: the field may start inside it, under a head or beside a margin)
      g.toggleAttribute('data-scaled', v.k !== 1)
      if (home) for (const p of ['--view-k', '--view-x', '--view-y']) g.style.removeProperty(p)
      else {
        g.style.setProperty('--view-k', String(v.k))
        g.style.setProperty('--view-x', `${v.x + s.offsetLeft * (1 - v.k)}px`)
        g.style.setProperty('--view-y', `${v.y + s.offsetTop * (1 - v.k)}px`)
      }
    }
    live.current.onView(v)
  }
  /** The view set from here (not by a gesture): d3 is told, so the next gesture starts from it. */
  const set = (v: View, settle = true) => {
    const s = stage.current as (HTMLDivElement & { __zoom?: ZoomTransform }) | null
    if (s) s.__zoom = d3Of(v)
    paint(v)
    if (settle) setRest((r) => (sameView(r, v) && r.k === v.k ? r : v))
  }
  const stop = () => {
    cancelAnimationFrame(raf.current)
    raf.current = 0
    flight.current = undefined
  }
  const clamp = (v: View) => clampView(v, live.current.bounds, live.current.field, live.current.min)
  const fly = (now: number) => {
    const c = flight.current
    if (!c) return void (raf.current = 0)
    const { field, min } = live.current
    const to = camOf(c.to, field),
      at = { cx: c.f.x[0], cy: c.f.x[1], k: Math.exp(c.f.x[2] / Z) }
    const k = c.far ? tripScale(at, to, field, min) : to.k
    const on = follow(c.f, [to.cx, to.cy, Math.log(k) * Z], c.pace, now - c.last)
    c.last = now
    if (!on) {
      raf.current = 0
      flight.current = undefined
      return set(c.to)
    }
    set(viewOfCam({ cx: c.f.x[0], cy: c.f.x[1], k: Math.exp(c.f.x[2] / Z) }, field), false)
    raf.current = requestAnimationFrame(fly)
  }
  const go = (to0: View, travel = true, o: { far?: boolean; pace?: number } = {}) => {
    const to = isHome(to0) ? HOME : clamp(to0),
      from = cur.current,
      was = flight.current
    if (!travel || calm() || (!was && sameView(from, to))) {
      stop()
      return set(to)
    }
    const { field } = live.current
    const a = camOf(from, field),
      b = camOf(to, field)
    // (under way already: the same follower, so its place and its speed carry on)
    const f = was?.f ?? follower([a.cx, a.cy, Math.log(a.k) * Z])
    const way = Math.hypot(b.cx - f.x[0], b.cy - f.x[1]) * b.k + (Math.abs(Math.log(b.k) * Z - f.x[2]) / Z) * field.w
    flight.current = { f, to, pace: o.pace ?? paceOf(way), far: !!o.far, last: was?.last ?? performance.now() }
    if (!raf.current) raf.current = requestAnimationFrame(fly)
  }
  const took = () => {
    touched.current = Date.now()
    live.current.onTake?.()
  }

  // --- the gestures ------------------------------------------------------------------------------------------------
  useEffect(() => {
    const s = stage.current as (HTMLDivElement & { __zoom?: ZoomTransform }) | null
    if (!s || !ready) return
    const sel = select<HTMLDivElement, unknown>(s)
    const z = zoom<HTMLDivElement, unknown>()
      .scaleExtent([live.current.min, K_MAX])
      .extent(() => {
        const r = live.current.measure()
        return [
          [0, 0],
          [r?.width ?? s.clientWidth, r?.height ?? s.clientHeight],
        ]
      })
      .filter((e: Event) => {
        if (e.type === 'wheel') return (e as WheelEvent).ctrlKey || (e as WheelEvent).metaKey // (a pinch is a wheel with ctrl)
        if (e.type === 'dblclick') return false // (a double click fits: below)
        if (e.type.startsWith('touch')) return (e as TouchEvent).touches.length > 1 // (one finger swipes the page's slides)
        const m = e as MouseEvent
        return !m.button && !m.ctrlKey && onGround(m.target)
      })
      // (a pinch's steps are small: ten times a wheel's, as the trackpad sends them on a Mac)
      .wheelDelta(
        (e: WheelEvent) =>
          -e.deltaY * (e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002) * (e.ctrlKey && onMac() ? 10 : 1),
      )
      .constrain((t) => {
        const zf = scaleOf(),
          v = viewOf(t, zf),
          c = clamp(v)
        return c.x === v.x && c.y === v.y ? t : d3Of(c, zf)
      })
      .on('start', (e: D3ZoomEvent<HTMLDivElement, unknown>) => {
        stop()
        if (e.sourceEvent) took()
        if (e.sourceEvent?.type === 'mousedown') s.dataset.panning = ''
      })
      .on('zoom', (e: D3ZoomEvent<HTMLDivElement, unknown>) => {
        touched.current = Date.now()
        moved.current = true
        paint(viewOf(e.transform))
      })
      .on('end', () => {
        delete s.dataset.panning
        // (a view a hair from where it opens is where it opens: the map is drawn untransformed again)
        const v = cur.current
        if (!isHome(v) && sameView(v, HOME)) set(HOME)
        else setRest(v)
      })
    zb.current = z
    sel.call(z).on('dblclick.zoom', null)
    s.__zoom = d3Of(cur.current)
    // two fingers on a trackpad, a wheel: the map goes with them (what scrolls under the pointer keeps its wheel)
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || scrollsUnder(e.target, s, e.deltaX, e.deltaY)) return
      e.preventDefault()
      stop()
      const zf = scaleOf(),
        unit = e.deltaMode === 1 ? 16 : e.deltaMode ? s.clientHeight : 1 / zf
      // (shift turns a wheel that only goes up and down sideways, as it does everywhere)
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit,
        dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit
      took()
      moved.current = true
      const v = cur.current
      set(clamp({ k: v.k, x: v.x - dx, y: v.y - dy }), false)
      clearTimeout(wheelEnd)
      wheelEnd = setTimeout(() => setRest(cur.current), 150)
    }
    let wheelEnd: ReturnType<typeof setTimeout> | undefined
    const dbl = (e: MouseEvent) => {
      if (!onGround(e.target)) return
      e.preventDefault()
      took()
      moved.current = false
      go(fitOf(live.current.bounds, live.current.field, live.current.pad), true, { pace: OWN })
    }
    s.addEventListener('wheel', wheel, { passive: false })
    s.addEventListener('dblclick', dbl)
    return () => {
      clearTimeout(wheelEnd)
      stop()
      sel.on('.zoom', null)
      s.removeEventListener('wheel', wheel)
      s.removeEventListener('dblclick', dbl)
      delete s.dataset.panning
    }
  }, [ready])
  useEffect(() => {
    zb.current?.scaleExtent([min, K_MAX])
  }, [min, ready])

  // --- it opens: as laid out, or fitted; a link may say a view (`?view=k,x,y`), for that visit's first map ------------
  const linked = useRef(viewOfParam(param('view')))
  const opened = useRef<string>(undefined)
  useLayoutEffect(() => {
    if (!ready || !size.w || !bounds) return
    const first = opened.current === undefined
    if (opened.current === resetKey) return
    opened.current = resetKey
    const said = first ? linked.current : undefined
    linked.current = undefined
    moved.current = !!said
    go(said ?? opens(), !first)
  }, [ready, resetKey, size.w > 0, !!bounds])
  // the field or the map changed under it (a resize, the lane opened): the view stays, unless the map would be lost
  useLayoutEffect(() => {
    if (!ready || opened.current === undefined) return
    const v = cur.current
    // (not moved by you: it opens anew for the field as it is now, travelling, so a panel opening or closing over the
    // field's foot leaves the whole map in view; moved by you, it stays where you put it)
    if (!moved.current) return go(opens())
    if (raf.current || isHome(v)) return
    const c = clamp(v)
    if (!sameView(c, v) || c.k !== v.k) set(c)
  }, [field, bounds?.x, bounds?.y, bounds?.w, bounds?.h, min])
  useEffect(() => stop, [])

  const yours = () => Date.now() - touched.current < GIVE_WAY_MS
  const centre = () => ({ x: live.current.field.w / 2, y: live.current.field.y + live.current.field.h / 2 })
  const reveal: BoardView['reveal'] = (r, o) => {
    if (o?.agent && yours()) return
    const v = cur.current,
      f = live.current.field
    if (inView(v, r, f, 4)) return
    moved.current = true // (no longer where it opens: a change of the field leaves it here)
    go(revealOf(v, r, f))
  }
  const pageToMap: BoardView['pageToMap'] = (r) => {
    const a = live.current.measure(),
      z = scaleOf()
    if (!a) return { x: 0, y: 0, w: 0, h: 0 }
    return rectToMap(cur.current, {
      x: (r.left - a.left) / z,
      y: (r.top - a.top) / z,
      w: r.width / z,
      h: r.height / z,
    })
  }
  return {
    now: () => cur.current,
    rest,
    min,
    // (your own controls: from where the camera is going when it is under way, so two presses add up)
    zoomBy: (f) => {
      took()
      moved.current = true
      const v = flight.current?.to ?? cur.current
      go(zoomAt(v, v.k * f, centre(), live.current.min), true, { pace: OWN })
    },
    panBy: (dx, dy) => {
      took()
      moved.current = true
      const v = flight.current?.to ?? cur.current
      go({ k: v.k, x: v.x + dx, y: v.y + dy }, true, { pace: OWN })
    },
    fit: () => {
      took()
      moved.current = false
      go(fitOf(live.current.bounds, live.current.field, live.current.pad), true, { pace: OWN })
    },
    reveal,
    home: (o) => {
      if (o?.agent && yours()) return
      moved.current = false
      go(opens())
    },
    pageToMap,
    frame: (r, o) => {
      const f = live.current.field,
        room = { ...f, h: Math.max(120, f.h - (o?.foot ?? 0)) }
      // (from where it is, at the scale it is going to: a trip under way may be zoomed out for the way)
      const end = flight.current?.to.k ?? cur.current.k
      const v = viewOfCam({ ...camOf(cur.current, f), k: end }, f)
      const to = frameOf(v, r, room)
      if (!flight.current && sameView(to, cur.current)) return
      moved.current = true
      go(to, true, { far: true })
    },
    ahead: (r) => {
      const to = flight.current?.to
      if (!to) return r
      const a = live.current.measure(),
        z = scaleOf(),
        m = pageToMap(r)
      if (!a) return r
      return {
        left: a.left + (m.x * to.k + to.x) * z,
        top: a.top + (m.y * to.k + to.y) * z,
        width: m.w * to.k * z,
        height: m.h * to.k * z,
      }
    },
    settle: () => {
      const c = flight.current
      if (!c) return
      const [cx, cy, z] = coast(c.f, c.pace)
      c.to = clamp(viewOfCam({ cx, cy, k: Math.exp(z / Z) }, live.current.field))
      c.far = false
    },
    moving: () => !!flight.current,
    pace: (p) => {
      if (flight.current) flight.current.pace = p
    },
  }
}

export { K_MAX, K_STEP }
