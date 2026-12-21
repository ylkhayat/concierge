// A sheet from the bottom, as iOS draws one: a grabber, at half height or full (its detents), dragged between them and
// down to close. At half its content doesn't scroll and a drag anywhere moves the sheet (up opens it full); at full the
// content scrolls, and a pull down from its top, or a drag on its grabber, brings it down. It lives in the history
// (nav.ts): it closes through Back, so a pull down, a tap outside, Escape and the phone's Back are one way out. The
// page behind steps back while it is full (ios.css, data-sheet on the app).
import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Tap } from './kit.tsx'
import { back } from './nav.ts'
import { settle, type Detent } from './gesture.ts'

const OUT = 300 // ms it takes to leave (ios.css ios-sheet-out)

export function Sheet({
  open,
  heading,
  detents = ['half', 'full'],
  children,
  label,
}: {
  open: boolean
  heading?: ReactNode
  /** the heights it stops at; it opens at the first */
  detents?: Detent[]
  children: ReactNode
  /** its name for a screen reader, when the heading is not words */
  label?: string
}) {
  const [shown, setShown] = useState(open)
  const [detent, setDetent] = useState<Detent>(detents[0])
  const [drag, setDrag] = useState<number>() // its offset while dragged
  const panel = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(0) // the panel's height, and the window's
  const [vh, setVh] = useState(() => innerHeight)
  const kept = useRef(children)
  if (open) kept.current = children
  useEffect(() => {
    if (open) {
      setShown(true)
      setDetent(detents[0])
      return
    }
    const t = setTimeout(() => setShown(false), OUT)
    return () => clearTimeout(t)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!shown) return
    const f = () => {
      setH(panel.current?.offsetHeight ?? 0)
      setVh(innerHeight)
    }
    f()
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [shown])
  const halfAt = detents.includes('half') ? Math.max(0, h - vh * 0.52) : undefined
  const at = detent === 'half' && halfAt !== undefined ? halfAt : 0
  // the app behind steps back while this is full
  const full = open && (drag ?? at) < 40
  useEffect(() => {
    const app = document.querySelector<HTMLElement>('.ios')
    if (!app || !full) return
    app.dataset.sheet = 'full'
    return () => {
      delete app.dataset.sheet
    }
  }, [full])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && back()
    addEventListener('keydown', esc)
    panel.current?.focus({ preventScroll: true })
    return () => removeEventListener('keydown', esc)
  }, [open])

  // a drag: on the grabber always; on the content when it is at half, or at full from its very top, downwards
  const g = useRef<{ y0: number; base: number; last: number; lt: number; v: number; on: boolean }>(undefined)
  const begin = (y: number) => {
    g.current = { y0: y, base: at, last: y, lt: Date.now(), v: 0, on: false }
  }
  const move = (y: number, fromBody: boolean): boolean => {
    const s = g.current
    if (!s) return false
    const dy = y - s.y0
    if (!s.on) {
      if (Math.abs(dy) < 6) return false
      if (fromBody && detent === 'full' && (dy < 0 || (body.current?.scrollTop ?? 0) > 0)) {
        g.current = undefined
        return false
      }
      s.on = true
    }
    const now = Date.now()
    s.v = (y - s.last) / Math.max(1, now - s.lt)
    s.last = y
    s.lt = now
    const o = s.base + dy
    setDrag(o < 0 ? o * 0.25 : o)
    return true
  }
  const end = () => {
    const s = g.current
    g.current = undefined
    if (!s?.on) return
    const y = drag ?? at
    setDrag(undefined)
    const to = settle(y, s.v, { half: halfAt, full: 0 }, h)
    if (to === 'close') back()
    else setDetent(to)
  }
  // touches on the content: they must be able to say no to its scroll
  useEffect(() => {
    const el = body.current
    if (!el || !shown) return
    const ts = (e: TouchEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input, [data-noswipe]')) return
      begin(e.touches[0].clientY)
    }
    const tm = (e: TouchEvent) => {
      if (move(e.touches[0].clientY, true)) e.preventDefault()
    }
    el.addEventListener('touchstart', ts, { passive: true })
    el.addEventListener('touchmove', tm, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', ts)
      el.removeEventListener('touchmove', tm)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  })

  if (!shown) return null
  const host = document.querySelector('.ios') ?? document.body
  return createPortal(
    <>
      <div className="ios-sheet-scrim" data-leaving={open ? undefined : ''} onClick={() => open && back()} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof heading === 'string' ? heading : undefined)}
        tabIndex={-1}
        className="ios-sheet"
        data-detent={detent}
        data-dragging={drag !== undefined ? '' : undefined}
        data-leaving={open ? undefined : ''}
        style={{ translate: `0 ${drag ?? at}px` }}
      >
        <div
          className="ios-sheet-grip"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            e.currentTarget.setPointerCapture(e.pointerId)
            begin(e.clientY)
          }}
          onPointerMove={(e) => g.current && move(e.clientY, false)}
          onPointerUp={() => {
            // a tap on the grabber goes to the other height (as the system's does)
            if (g.current && !g.current.on && detents.length > 1) {
              g.current = undefined
              setDetent(detent === 'full' ? 'half' : 'full')
            } else end()
          }}
          onPointerCancel={end}
        >
          <div className="ios-sheet-head">
            <div className="min-w-0 ios-headline">{heading}</div>
            <Tap className="ios-close" aria-label="Close" onClick={() => back()}>
              <X aria-hidden />
            </Tap>
          </div>
        </div>
        <div ref={body} className="ios-sheet-body">
          {open ? children : kept.current}
        </div>
      </div>
    </>,
    host,
  )
}
