// The cursor as it is drawn: the Board's own pointer and bubble (work/board.css), over the whole app. ONE loop a frame reads the
// step's element and puts everything from that one rectangle: the pointer, its bubble, the ring on the box it shows, the marks
// on the boxes it has shown, and the way it came. It takes no room and no focus: nothing under it ever moves.
//
// HOW IT MOVES (follow.ts: one follower for the pointer, one for where the bubble hangs from it). A step is ANNOUNCED first: its
// box lights, and a moment later the pointer leaves. Where the box is in a camera (camera.ts: the Board, the Codebase map) the camera is
// asked to show it, and the pointer goes to where the box WILL be, at the camera's own pace: the two leave together and arrive
// together. A new step while under way bends the move from where it is and how fast it goes; it never restarts and never cuts.
// At rest the pointer is ON its box: it rides it rigidly through a scroll, a resize or your own pan.
// YOUR HAND ON THE MAP: the guide gives way at once (it pauses, the camera is yours) and its bubble offers "Back to the guide".
// WHERE THE BUBBLE IS (room.ts): in the pane of its step, never over the chat box, its card or the pane beside it. A walk's bubble
// opens at its first place as the pointer gets there: the one that said "Looking" at the chat box is not dragged over the page.
// STOP: the camera coasts to rest and the cursor fades where it is.
// ONE COLOUR (hue.ts): the pointer, the bubble, the ring, the way and the marks are all the guide's own hue, its seat's too.
// ← → walk the steps, Esc or the cross ends it, any other key or a click elsewhere pauses it, and once it is done sends it away.
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronLeft, ChevronRight, LocateFixed, RotateCcw, X } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { calm, smooth } from '../../lib.ts'
import { wordMs, wordsOf } from '../work/tour.ts'
import { dwellMs, dwells, headOf, type Anchor, type Rect } from '../work/tourPlayer.ts'
import '../work/board.css'
import './cursor.css'
import { cameras, type Camera } from './camera.ts'
import { cursor, type State } from './cursor.ts'
import { follow, follower, jump, moving, PACE_MAX, paceOf, type Follower } from './follow.ts'
import { hueVar } from './hue.ts'
import { anchorIn, insetIn, OVER, PANES } from './room.ts'
import { wayOf } from './way.ts'

const PRESS_MS = 420 // the words are read, then the door is pressed: a beat the eye sees
const LOST_MS = 1600 // a step whose place never comes is passed over
const ANNOUNCE_MS = 130 // the box lights, then the pointer leaves: where it is going is seen before it goes
const LEAVE_MS = 200 // stopped: it fades where it is
const box = () => document.querySelector('.dock-row .work-box')

/** Where an element is on the page, now. The cursor is drawn over the page: it reads the places it points at, every frame. */
const placeOf = (e: Element) => e.getBoundingClientRect()

/** The panes an element is in, innermost first. */
function panesOf(e: Element) {
  const out: Element[] = []
  for (let p = e.closest(PANES); p; p = p.parentElement?.closest(PANES) ?? null) out.push(p)
  return out
}

/** Scrolls the pane the place is in, that one alone, by `d`: scrollIntoView moves every box around it, the shell too. */
function bring(el: Element, d: number) {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))
      return p.scrollBy({ top: d, behavior: smooth() })
}

type On = Exclude<State, { phase: 'off' }>
// (a walk, told from every other: two guides each number their own walks from one)
const walks = new WeakMap<object, number>()
let walkN = 0
const walkOf = (t: object) => walks.get(t) ?? (walks.set(t, ++walkN), walkN)
export function Cursor() {
  const s = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get)
  // stopped: what was drawn stays a moment and fades (never cut), in the colour it had
  const kept = useRef<{ s: On; hue: number | undefined }>(undefined)
  const [, redraw] = useState(0)
  if (s.phase !== 'off') kept.current = { s, hue: cursor.hue() }
  const off = s.phase === 'off'
  useEffect(() => {
    if (!off || !kept.current) return
    const t = setTimeout(
      () => {
        kept.current = undefined
        redraw((n) => n + 1)
      },
      calm() ? 0 : LEAVE_MS,
    )
    return () => clearTimeout(t)
  }, [off])
  const k = kept.current
  return k ? <Drawn s={k.s} hue={k.hue} leaving={off} /> : null
}

function Drawn({ s, hue, leaving }: { s: On; hue: number | undefined; leaving: boolean }) {
  const layer = useRef<HTMLDivElement>(null),
    fieldEl = useRef<HTMLDivElement>(null),
    ptr = useRef<HTMLDivElement>(null),
    hang = useRef<HTMLDivElement>(null),
    say = useRef<HTMLElement>(null),
    light = useRef<HTMLDivElement>(null),
    way = useRef<SVGPathElement>(null),
    marks = useRef<(HTMLElement | null)[]>([])
  const tour = s.phase === 'tour' ? s : undefined
  const step = tour?.tour.steps[tour.i]
  const key = tour ? `${walkOf(tour.tour)}:${tour.i}` : 'thinking'
  const [arrived, setArrived] = useState<string>()
  const [click, setClick] = useState(false)
  const [side, setSide] = useState<Anchor['bubble']['side']>('br')
  // your own hand took the camera this step is shown by: the guide has given way
  const [away, setAway] = useState(false)
  const words = useMemo(() => (step ? wordsOf(step.say) : []), [step])
  const [shown, setShown] = useState(0)
  const here = arrived === key
  // a walk that has not reached its first place yet: its bubble waits there, unseen
  const opening = !!tour && !here && !arrived?.startsWith(`${walkOf(tour.tour)}:`)
  const read = !!tour && here && shown >= words.length

  // ── where it is: one loop for as long as it is drawn ──
  const latest = useRef({ s, key, away, leaving, opening })
  latest.current = { s, key, away, leaving, opening }
  const camNow = useRef<Camera>(undefined)
  const back = useRef(() => {})
  useEffect(() => {
    let raf = 0,
      was = performance.now(),
      on = '', // the step the loop is on
      walk = -1,
      start = 0,
      leaveAt: number | undefined, // announced: when the pointer leaves
      left = false,
      there = false,
      locked = false, // at rest ON its box: it rides it
      rested = true, // it was at rest when this step came
      scrolled = false,
      pace = PACE_MAX,
      bpace = PACE_MAX,
      paceTo = PACE_MAX,
      bpaceTo = PACE_MAX,
      paced = { x: Infinity, y: Infinity },
      el: Element | undefined,
      lit = 0,
      last = '',
      around = '' // the panes it was placed in
    // the pointer; the bubble on its way (its own place, at the pointer's pace: it never leaves the field between two places
    // that are both in it); the bubble at rest (where it hangs from the tip: it rides the box with the pointer)
    let pf: Follower | undefined, bf: Follower | undefined, of: Follower | undefined
    let hangs = false
    // what each walk has stood on (a guide left for another keeps its marks for when it is come back to)
    const kept = new Map<number, { seen: Map<number, Element>; stood?: Element }>()
    let seen = new Map<number, Element>() // the steps it has stood on, by their number
    let stood: Element | undefined // the last box it stood on: where the way starts
    let trip: { from: Element; far: number; p: number; done?: number } | undefined
    let anchored: { k: string; a: Anchor } | undefined
    back.current = () => {
      setAway(false)
      latest.current.away = false
      locked = false
      if (el) camNow.current?.show(el)
      paced = { x: Infinity, y: Infinity }
    }
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = now - was
      was = now
      const l = layer.current
      if (!l) return
      const { s, key, away, opening } = latest.current
      const base = placeOf(l),
        z = base.width / l.offsetWidth || 1 // (the app may be zoomed: everything here is in the layer's own pixels)
      const pageRect = (r: { left: number; top: number; width: number; height: number }): Rect => ({
        x: (r.left - base.left) / z,
        y: (r.top - base.top) / z,
        w: r.width / z,
        h: r.height / z,
      })
      const st = s.phase === 'tour' ? s.tour.steps[s.i] : undefined
      if (key !== on) {
        // a new step: the one it stood on is marked, the pointer is free of it, and this one is announced
        if (s.phase === 'tour' && walkOf(s.tour) !== walk) {
          if (walk >= 0) kept.set(walk, { seen, stood })
          walk = walkOf(s.tour)
          seen = kept.get(walk)?.seen ?? new Map()
          stood = kept.get(walk)?.stood
          trip = undefined
        }
        rested = locked || !pf
        on = key
        start = now
        leaveAt = undefined
        left = there = locked = scrolled = hangs = false
        paced = { x: Infinity, y: Infinity }
        lit = 0
        el = undefined
        if (latest.current.away) {
          setAway(false)
          latest.current.away = false
        }
        if (s.phase === 'tour' && st) s.tour.reveal?.(st)
      }
      const found = st && s.phase === 'tour' ? s.tour.find(st.at) : (box() ?? undefined)
      if (!found) {
        // gone before it was reached: on to the next, never a pointer on nothing (reached already: it stays where it was)
        if (st && !there && now - start > LOST_MS && !latest.current.leaving) {
          there = true
          if (s.phase === 'tour' && s.i === s.tour.steps.length - 1) {
            cursor.close()
            s.tour.lost?.()
          } else cursor.act({ do: 'next' })
        }
        return
      }
      el = found
      const cam = st ? cameras.of(el) : undefined
      camNow.current = cam
      const here = el
      const over = [...document.querySelectorAll(OVER)]
        .filter((e) => !e.contains(here))
        .map((e) => pageRect(placeOf(e)))
        .filter((o) => o.w > 0 && o.h > 0)
      // (the top of the chat: its card, when one is over the box)
      const chatTop = Math.min(
        ...[...document.querySelectorAll('.dock-row :is(.work-box, .dock-card > *)')]
          .map((e) => pageRect(placeOf(e)))
          .filter((o) => o.h > 0)
          .map((o) => o.y),
        l.offsetHeight,
      )
      const calmed = calm()
      // ── announced, then it leaves: the camera is asked for the box, a pane is scrolled to it ──
      if (!left) {
        // (announced only from rest: under way already, it bends to the new step at once, it never waits in mid air)
        leaveAt ??= now + (pf && st && !calmed && rested ? ANNOUNCE_MS : 0)
        if (now >= leaveAt) {
          left = true
          if (cam) {
            if (!away) cam.show(el)
          } else if (st && !scrolled) {
            const r = pageRect(placeOf(el)),
              foot = chatTop
            if (r.y < 60 || r.y + Math.min(r.h, 160) > foot - 90)
              bring(el, r.h > foot * 0.6 ? r.y - 90 : r.y + r.h / 2 - foot / 2)
          }
          scrolled = true
          if (stood && stood !== el && stood.isConnected) trip = { from: stood, far: 0, p: 0 }
        }
      }
      const pr = placeOf(el)
      const r = pageRect(pr)
      // where the box will be once the camera rests: the pointer goes THERE, so the two arrive together
      const flying = !!cam && left && !away && cam.moving()
      const ahead = (e: Element) => (flying ? pageRect(cam.ahead(placeOf(e))) : pageRect(placeOf(e)))
      const rr = flying ? pageRect(cam.ahead(pr)) : r
      // the field: what a camera shows is seen only inside it, and the bubble stays in it
      const whole = { x: 0, y: 0, w: l.offsetWidth, h: l.offsetHeight }
      const field = cam ? pageRect(placeOf(cam.root)) : whole
      const rooms = (cam ? [field] : [...panesOf(el).map((p) => pageRect(placeOf(p))), whole]).map((p) =>
        insetIn(p, cam ? p : whole),
      )
      const size = { w: say.current?.offsetWidth ?? 0, h: say.current?.offsetHeight ?? 0 }
      let tip: { x: number; y: number }, bubble: { x: number; y: number; side: Anchor['bubble']['side'] }
      if (st) {
        // (what is around it counts too: a card comes over the chat box, a pane opens)
        const k = [rr, ...rooms, ...over]
          .flatMap((o) => [o.x, o.y, o.w, o.h])
          .concat(size.w, size.h, s.phase === 'tour' ? s.i : -1)
          .map(Math.round)
          .join()
        if (anchored?.k !== k) {
          const after = s.phase === 'tour' ? s.tour.steps[s.i + 1] : undefined,
            next = after && s.phase === 'tour' ? s.tour.find(after.at) : undefined
          // (in a camera's field: of the sides that fit, the one that covers least of the map's other boxes)
          const others = cam
            ? [...(cam.page?.(here) ?? cam.root).querySelectorAll('[data-node]')]
                .filter((e) => e !== here && !e.contains(here) && !here.contains(e))
                .map((e) => (e.classList.contains('xb-region') ? { ...ahead(e), h: 34 } : headOf(ahead(e))))
            : undefined
          anchored = {
            k,
            a: anchorIn(rooms, {
              ...(next && next !== el && !next.contains(el) && { next: ahead(next) }),
              node: rr,
              titleLen: Math.min(22, (el.textContent ?? '').trim().length),
              size,
              obstacles: over,
              ...(others && { others }),
            }),
          }
        }
        tip = anchored.a.tip
        bubble = anchored.a.bubble
      } else {
        tip = { x: r.x + 20, y: Math.min(r.y, chatTop) - 44 }
        bubble = { x: tip.x + 18, y: tip.y + 4, side: 'br' }
      }
      const goal = [tip.x, tip.y],
        place = [bubble.x, bubble.y],
        hung = [bubble.x - tip.x, bubble.y - tip.y]
      if (!pf || !bf || !of) {
        pf = follower(goal)
        bf = follower(place)
        of = follower(hung)
      }
      if (calmed) {
        jump(pf, goal)
        jump(bf, place)
        jump(of, hung)
        hangs = true
        if (left) locked = true
      } else if (locked) jump(pf, goal)
      else if (!left && rested) {
        // announced, not yet gone: it stays on the box it stood on
      } else {
        // (one pace for the pointer and the camera, by the longer of their two ways: they are one move)
        // (stopped under way: it keeps the pace it has, and comes to rest with the camera)
        if (Math.hypot(goal[0] - paced.x, goal[1] - paced.y) > 24 && !latest.current.leaving) {
          paced = { x: goal[0], y: goal[1] }
          // (a turn under way has the speed it carries to spend as well: that counts as way, so it pushes no harder)
          const wayOfIt = (f: Follower, to: number[]) =>
            Math.hypot(to[0] - f.x[0], to[1] - f.x[1]) + Math.hypot(f.v[0], f.v[1]) * 0.3
          const far = Math.max(wayOfIt(pf, goal), Math.hypot(rr.x - r.x, rr.y - r.y))
          paceTo = paceOf(far)
          // (the bubble may have farther to go than the pointer, to the box's other side: never faster than its own way allows)
          bpaceTo = Math.min(paceTo, paceOf(wayOfIt(bf, place)))
          // (from rest it starts at that pace; under way it comes to it)
          if (!moving(pf)) {
            pace = paceTo
            bpace = bpaceTo
          }
          if (trip && !trip.far) trip.far = Math.max(1, Math.hypot(goal[0] - pf.x[0], goal[1] - pf.x[1]))
        }
        // (a pace changes over a moment, never in one frame: a turn pushes no harder than a start)
        const ease = Math.min(1, dt / 140)
        pace += (paceTo - pace) * ease
        bpace += (bpaceTo - bpace) * ease
        if (flying) cam.pace(pace)
        if (!follow(pf, goal, pace, dt)) locked = true
      }
      // (the window or a pane took another size: at rest the bubble is on its new side at once, it does not swing over the page)
      const panes = rooms.flatMap((o) => [o.x, o.y, o.w, o.h].map(Math.round)).join()
      const resized = panes !== around
      around = panes
      if (opening || (resized && hangs && locked)) {
        // opening: where it will stand
        jump(bf, place)
        jump(of, hung)
        hangs = true
      } else if (!calmed && (left || !rested)) {
        if (hangs && locked) {
          // at rest: it hangs from the tip (a change of side swings it there), and so rides the box as rigidly as the pointer
          follow(of, hung, PACE_MAX, dt)
          jump(bf, [pf.x[0] + of.x[0], pf.x[1] + of.x[1]])
        } else {
          hangs = !follow(bf, place, bpace, dt) && locked
          if (hangs) jump(of, hung)
        }
      }
      if (locked && !there && !(flying && cam.moving())) {
        there = true
        setArrived(key)
      }
      const at = { x: pf.x[0], y: pf.x[1] }
      // ── the way it came: drawn as far as the pointer has gone, then it fades ──
      const w = way.current
      if (w) {
        if (trip && trip.from.isConnected && trip.from !== el) {
          const a = pageRect(placeOf(trip.from))
          const togo = Math.hypot(goal[0] - at.x, goal[1] - at.y)
          trip.p = locked ? 1 : Math.max(trip.p, trip.far ? 1 - Math.min(1, togo / trip.far) : 0)
          if (locked) trip.done ??= now
          w.setAttribute(
            'd',
            wayOf({ ...a, x: a.x - field.x, y: a.y - field.y }, { ...r, x: r.x - field.x, y: r.y - field.y }),
          )
          w.style.strokeDashoffset = String(1 - trip.p)
          w.toggleAttribute('data-on', !trip.done)
        } else w.removeAttribute('data-on')
      }
      const put = `${at.x},${at.y},${bf.x[0]},${bf.x[1]},${r.x},${r.y},${r.w},${r.h},${field.x},${field.y},${field.w},${field.h}`
      if (put !== last) {
        last = put
        if (ptr.current) ptr.current.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`
        if (hang.current) hang.current.style.transform = `translate3d(${bf.x[0]}px, ${bf.x[1]}px, 0)`
        const f = fieldEl.current
        if (f) {
          f.style.transform = `translate3d(${field.x}px, ${field.y}px, 0)`
          f.style.width = `${field.w}px`
          f.style.height = `${field.h}px`
        }
        if (light.current) {
          light.current.style.transform = `translate3d(${r.x - field.x - 3}px, ${r.y - field.y - 3}px, 0)`
          light.current.style.width = `${r.w + 6}px`
          light.current.style.height = `${r.h + 6}px`
        }
        setSide(bubble.side)
      }
      // (the ring comes on a frame after it is put on the new box: it fades in there, it never slides between two boxes)
      if (light.current && st) {
        if (lit < 2) lit++
        light.current.toggleAttribute('data-on', lit >= 2)
      }
      // ── the boxes it has stood on keep its mark ──
      if (locked && there && st && s.phase === 'tour') {
        seen.set(s.i, el)
        stood = el
      }
      for (let i = 0; i < marks.current.length; i++) {
        const m = marks.current[i]
        let e = seen.get(i)
        if (!m) continue
        // (the page drew the box anew, after a visit elsewhere: the mark is on the box that is there now)
        if (e && !e.isConnected && s.phase === 'tour' && s.tour.steps[i]) {
          e = s.tour.find(s.tour.steps[i].at)
          if (e) seen.set(i, e)
        }
        const show = !!e && e.isConnected && !(s.phase === 'tour' && s.i === i)
        if (show && e) {
          const b = pageRect(placeOf(e))
          m.style.transform = `translate3d(${b.x - field.x - 3}px, ${b.y - field.y - 3}px, 0)`
        }
        m.toggleAttribute('data-on', show)
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // ── your hand on the map: the guide gives way, at once ──
  const wasPlaying = useRef(false)
  useEffect(() => {
    if (!tour || leaving) return
    return cameras.onTook((c) => {
      if (c !== camNow.current) return
      wasPlaying.current = cursor.get().phase === 'tour' && (cursor.get() as { mode?: string }).mode === 'playing'
      setAway(true)
      cursor.act({ do: 'input' })
    })
  }, [!!tour, leaving])
  // ── stopped while under way: the camera is let go, it coasts to rest ──
  useEffect(() => {
    if (leaving) camNow.current?.settle()
  }, [leaving])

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
  const running = !!tour && !leaving && !away && dwells({ i: tour.i, n, mode: tour.mode }, read)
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
    if (!tour || leaving) return
    const elsewhere = () => {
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
      if (!go || typing || e.metaKey || e.ctrlKey || e.altKey) return elsewhere()
      e.preventDefault()
      e.stopImmediatePropagation()
      cursor.act({ do: go })
    }
    // (its own press on a door is not yours: isTrusted)
    const down = (e: Event) => {
      if (e.isTrusted && !(e.target as Element | null)?.closest?.('[data-cursor], .dock-card')) elsewhere()
    }
    addEventListener('keydown', on, true)
    addEventListener('pointerdown', down, true)
    return () => {
      removeEventListener('keydown', on, true)
      removeEventListener('pointerdown', down, true)
    }
  }, [!!tour, leaving])

  return (
    <div
      ref={layer}
      className="cur"
      data-cursor
      data-phase={s.phase}
      data-leaving={leaving ? '' : undefined}
      style={hueVar(hue)}
    >
      {/* what is on the page itself, inside the field that shows it: the ring on the box, the marks, the way it came */}
      <div ref={fieldEl} className="cur-field" aria-hidden>
        <svg className="cur-ways">
          <path ref={way} className="cur-way" pathLength={1} />
        </svg>
        {tour && <div ref={light} className="cur-light" />}
        {tour?.tour.steps.map((_, i) => (
          <i
            key={i}
            ref={(e) => {
              marks.current[i] = e
            }}
            className="cur-seen"
          />
        ))}
      </div>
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
      <div ref={hang} className="xb-tourfollow">
        <section
          ref={say}
          className="xb-say cur-say"
          data-side={side}
          data-going={tour && !here ? '' : undefined}
          data-wait={opening ? '' : undefined}
          aria-live="polite"
          aria-label={tour ? `Concierge, step ${tour.i + 1} of ${n}` : 'Concierge'}
        >
          {/* (a step's words and its foot are new with the step: they fade in, in a bubble that is already on its way) */}
          {tour ? (
            <p key={`w:${key}`} className="xb-say-text cur-new">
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
          <span key={`f:${key}`} className="cur-foot cur-new">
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
                    data-seen={i < tour.i ? '' : undefined}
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
              {/* a walk by hand: the two ways to move, always there (off at either end, so nothing shifts) */}
              {tour?.tour.manual && n > 1 && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={ChevronLeft}
                    label="Back (←)"
                    disabled={tour.i === 0}
                    onClick={() => cursor.act({ do: 'prev' })}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={ChevronRight}
                    label="Next (→)"
                    disabled={tour.i >= n - 1}
                    onClick={() => cursor.act({ do: 'go', i: tour.i + 1 })}
                  />
                </>
              )}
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
          {/* your hand took the map: the way back, hung under the bubble (it takes no room in it, nothing in it moves) */}
          {tour && away && !leaving && (
            <span className="cur-under">
              <Button
                variant="ghost"
                size="sm"
                icon={LocateFixed}
                className="cur-back"
                data-back
                onClick={() => {
                  back.current()
                  if (wasPlaying.current) cursor.act({ do: 'resume' })
                }}
              >
                Back to the guide
              </Button>
            </span>
          )}
        </section>
      </div>
    </div>
  )
}
