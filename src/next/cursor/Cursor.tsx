// The cursor as it is drawn: the Board's own pointer and bubble (work/board.css), over the whole app. One loop a frame reads the
// step's element, and puts the pointer, its bubble and the soft light on the element from that ONE rectangle, so they stay on it
// through a scroll, a resize or the page moving. It takes no room and no focus: nothing under it ever moves.
// ← → walk the steps, Esc or the cross ends it, any other key or a click elsewhere pauses it, and once it is done sends it away.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { calm, smooth } from '../../lib.ts'
import { wordMs, wordsOf } from '../work/tour.ts'
import { anchorOf, dwellMs, dwells, glideAt, tripMs, type Anchor, type Rect } from '../work/tourPlayer.ts'
import '../work/board.css'
import './cursor.css'
import { cursor, type State } from './cursor.ts'
import { hueVar } from './hue.ts'

const PRESS_MS = 420 // the words are read, then the door is pressed: a beat the eye sees
const LOST_MS = 1600 // a step whose place never comes is passed over
const box = () => document.querySelector('.dock-row .work-box')

/** Scrolls the pane the place is in, that one alone, by `d`: scrollIntoView moves every box around it, the shell too. */
function bring(el: Element, d: number) {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))
      return p.scrollBy({ top: d, behavior: smooth() })
}

export function Cursor() {
  const s = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get)
  return s.phase === 'off' ? null : <Drawn s={s} />
}

function Drawn({ s }: { s: Exclude<State, { phase: 'off' }> }) {
  const layer = useRef<HTMLDivElement>(null),
    ptr = useRef<HTMLDivElement>(null),
    follow = useRef<HTMLDivElement>(null),
    say = useRef<HTMLElement>(null),
    light = useRef<HTMLDivElement>(null)
  const tour = s.phase === 'tour' ? s : undefined
  const step = tour?.tour.steps[tour.i]
  const key = tour ? `${tour.id}:${tour.i}` : 'thinking'
  const [arrived, setArrived] = useState<string>()
  const [click, setClick] = useState(false)
  const [side, setSide] = useState<Anchor['bubble']['side']>('br')
  const words = useMemo(() => (step ? wordsOf(step.say) : []), [step])
  const [shown, setShown] = useState(0)
  const here = arrived === key
  const read = !!tour && here && shown >= words.length

  // ── where it is ──
  const drawn = useRef<{ x: number; y: number }>(undefined)
  const latest = useRef({ s, key })
  latest.current = { s, key }
  useLayoutEffect(() => {
    const { s } = latest.current
    if (s.phase === 'tour') s.tour.reveal?.(s.tour.steps[s.i])
    const start = performance.now()
    let raf = 0,
      scrolled = false,
      there = false,
      trip: { from: { x: number; y: number }; t0: number; ms: number } | undefined,
      last = ''
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const l = layer.current
      if (!l) return
      const base = l.getBoundingClientRect(),
        z = base.width / l.offsetWidth || 1 // (the app may be zoomed: everything here is in the layer's own pixels)
      const rectOf = (e: Element): Rect => {
        const r = e.getBoundingClientRect()
        return { x: (r.left - base.left) / z, y: (r.top - base.top) / z, w: r.width / z, h: r.height / z }
      }
      const st = s.phase === 'tour' ? s.tour.steps[s.i] : undefined
      const el = st && s.phase === 'tour' ? s.tour.find(st.at) : box()
      if (!el) {
        // gone before it was reached: on to the next, never a pointer on nothing (reached already: it stays where it was)
        if (st && !there && now - start > LOST_MS) {
          there = true
          if (s.phase === 'tour' && s.i === s.tour.steps.length - 1) {
            cursor.close()
            s.tour.lost?.()
          } else cursor.act({ do: 'next' })
        }
        return
      }
      const dock = box()
      const room = { x: 12, y: 12, w: l.offsetWidth - 24, h: l.offsetHeight - 24 }
      if (st && !scrolled) {
        scrolled = true
        const r = rectOf(el),
          foot = dock ? rectOf(dock).y : room.h
        if (r.y < 60 || r.y + Math.min(r.h, 160) > foot - 90)
          bring(el, r.h > foot * 0.6 ? r.y - 90 : r.y + r.h / 2 - foot / 2)
      }
      const r = rectOf(el)
      const size = { w: say.current?.offsetWidth ?? 0, h: say.current?.offsetHeight ?? 0 }
      let tip: { x: number; y: number }, bubble: { x: number; y: number; side: Anchor['bubble']['side'] }
      if (st) {
        const after = s.phase === 'tour' ? s.tour.steps[s.i + 1] : undefined,
          next = after && s.phase === 'tour' ? s.tour.find(after.at) : undefined
        const a = anchorOf({
          ...(next && next !== el && !next.contains(el) && { next: rectOf(next) }),
          node: r,
          titleLen: Math.min(22, (el.textContent ?? '').trim().length),
          board: room,
          size,
          obstacles: dock ? [rectOf(dock)] : [],
        })
        tip = a.tip
        bubble = a.bubble
      } else {
        tip = { x: r.x + 20, y: r.y - 44 }
        bubble = { x: tip.x + 18, y: tip.y + 4, side: 'br' }
      }
      const from = drawn.current
      if (!trip)
        trip = { from: from ?? tip, t0: now, ms: from ? tripMs(Math.hypot(tip.x - from.x, tip.y - from.y), calm()) : 0 }
      const k = trip.ms ? Math.min(1, (now - trip.t0) / trip.ms) : 1
      const at = k < 1 ? glideAt(trip.from, tip, k) : tip
      drawn.current = at
      const put = `${at.x},${at.y},${bubble.x},${bubble.y},${r.x},${r.y},${r.w},${r.h}`
      if (put !== last) {
        last = put
        if (ptr.current) ptr.current.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`
        if (follow.current)
          follow.current.style.transform = `translate3d(${bubble.x + at.x - tip.x}px, ${bubble.y + at.y - tip.y}px, 0)`
        if (light.current) {
          light.current.style.transform = `translate3d(${r.x - 4}px, ${r.y - 4}px, 0)`
          light.current.style.width = `${r.w + 8}px`
          light.current.style.height = `${r.h + 8}px`
        }
        setSide(bubble.side)
      }
      if (k >= 1 && !there) {
        there = true
        setArrived(key)
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [key])

  // ── what it says: word by word once it is there; a step already read shows whole ──
  const known = useRef(new Set<string>())
  useEffect(() => {
    if (!tour || !here) return setShown(0)
    if (calm() || known.current.has(key)) return setShown(words.length)
    let n = 0,
      t: ReturnType<typeof setTimeout>
    const ms = wordMs(words.length)
    const tick = () => {
      setShown(++n)
      if (n >= words.length) known.current.add(key)
      else t = setTimeout(tick, ms)
    }
    t = setTimeout(tick, ms)
    return () => clearTimeout(t)
  }, [key, here]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── read: its door is pressed (once), then the next step, or what comes after the last ──
  const opened = useRef(new Set<string>())
  const n = tour?.tour.steps.length ?? 0
  const running = !!tour && dwells({ i: tour.i, n, mode: tour.mode }, read)
  useEffect(() => {
    if (!running || !tour || !step) return
    const ts: ReturnType<typeof setTimeout>[] = []
    ts.push(
      setTimeout(() => {
        const door = !!step.open && !!tour.tour.open && !opened.current.has(key)
        const on = () => {
          if (tour.i === n - 1 && tour.tour.then) tour.tour.then()
          else cursor.act({ do: 'dwell' })
        }
        if (!door) return on()
        setClick(true)
        ts.push(
          setTimeout(() => {
            setClick(false)
            opened.current.add(key)
            tour.tour.open!(step)
            on()
          }, PRESS_MS),
        )
      }, dwellMs(step.say)),
    )
    return () => {
      ts.forEach(clearTimeout)
      setClick(false)
    }
  }, [running, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── the keys ──
  useEffect(() => {
    if (!tour) return
    const away = () => {
      const c = cursor.get()
      if (c.phase === 'tour' && c.mode === 'done') cursor.close()
      else cursor.act({ do: 'input' })
    }
    const on = (e: KeyboardEvent) => {
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'Escape'].includes(e.key)) return // (Esc: the dock's, ChatDock.tsx)
      const f = document.activeElement as HTMLInputElement | null
      const typing =
        !!f &&
        (f.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) &&
        (f.value ?? f.textContent ?? '') !== ''
      const go = e.key === 'ArrowRight' ? 'next' : e.key === 'ArrowLeft' ? 'prev' : undefined
      if (!go || typing || e.metaKey || e.ctrlKey || e.altKey) return away()
      e.preventDefault()
      e.stopImmediatePropagation()
      cursor.act({ do: go })
    }
    // (its own press on a door is not yours: isTrusted)
    const down = (e: Event) => {
      if (e.isTrusted && !(e.target as Element | null)?.closest?.('[data-cursor], .dock-card')) away()
    }
    addEventListener('keydown', on, true)
    addEventListener('pointerdown', down, true)
    return () => {
      removeEventListener('keydown', on, true)
      removeEventListener('pointerdown', down, true)
    }
  }, [!!tour])

  return (
    <div ref={layer} className="cur" data-cursor data-phase={s.phase} style={hueVar(cursor.hue())}>
      {tour && <div ref={light} className="cur-light" data-on={here ? '' : undefined} aria-hidden />}
      <div
        ref={ptr}
        className="xb-pointer"
        data-mode="tour"
        data-thinking={tour ? undefined : ''}
        data-click={click ? '' : undefined}
        aria-hidden
      >
        <svg viewBox="0 0 20 22" className="xb-cursor">
          <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
        </svg>
      </div>
      <div ref={follow} className="xb-tourfollow">
        <section
          ref={say}
          className="xb-say cur-say"
          data-side={side}
          data-wait={tour && !here ? '' : undefined}
          aria-live="polite"
          aria-label={tour ? `Concierge, step ${tour.i + 1} of ${n}` : 'Concierge'}
        >
          {tour ? (
            <p className="xb-say-text">
              {words.map((w, i) => {
                const off = i >= shown ? '' : undefined
                const T = w.code ? 'code' : 'span'
                return (
                  <Fragment key={i}>
                    <T className={w.lead ? 'xb-say-lead' : undefined} data-unseen={off}>
                      {w.text}
                    </T>{' '}
                  </Fragment>
                )
              })}
            </p>
          ) : (
            <p className="xb-say-text">
              <span className="animate-pulse">Looking at this page</span>
            </p>
          )}
          <span className="cur-foot">
            {tour && n > 1 && (
              <span className="xb-say-steps">
                {tour.tour.steps.map((_, i) => (
                  <Button
                    key={i}
                    variant="ghost"
                    size="sm"
                    className="xb-say-step"
                    aria-label={`Step ${i + 1}`}
                    aria-current={i === tour.i ? 'step' : undefined}
                    onClick={() => cursor.act({ do: 'go', i })}
                  >
                    <i />
                  </Button>
                ))}
              </span>
            )}
            {/* (how far along, in numbers too: the dots alone do not say how many are left) */}
            {tour && n > 1 && (
              <span className="cur-count">
                {tour.i + 1} / {n}
              </span>
            )}
            <span className="cur-keys">
              {tour?.mode === 'done' && n > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={RotateCcw}
                  label="Again"
                  onClick={() => cursor.act({ do: 'replay' })}
                />
              )}
              <Button
                variant="ghost"
                size="sm"
                icon={X}
                label={tour ? 'Close (Esc)' : 'Stop (Esc)'}
                onClick={() => cursor.close()}
              />
            </span>
          </span>
        </section>
      </div>
    </div>
  )
}
