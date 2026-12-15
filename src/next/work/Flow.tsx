// How it works, drawn: the change as who talks to whom (flow.ts places it). A few actors as lifelines, the messages as
// arrows top to bottom, a switch over the same actors: Before (the old way, the message that went wrong in red, ending in
// a ✕) and Now (what is new or changed in the accent, ending in a ✓). Play sends a token along the arrows of the side
// shown, each drawing itself as it crosses. The picture has one height for both sides, so the switch moves nothing; the
// arrows and words cross-fade in 220ms (reduced motion: instantly).
import { Check, Circle, Pause, Pencil, Play, Shield, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Msg, Picture } from '../../../server/sequence.ts'
import { Btn } from '../../design/Btn.tsx'
import { HoverCard, Tip } from '../../design/Tip.tsx'
import { geoOf, type Geo, type Item, type Side } from './flow.ts'

const BEAT = 700 // ms a message takes on a play: 450 drawing, the rest a pause
export type Cover = 'tested' | 'open' | undefined

type Run = { at?: number; playing: boolean; shake: number }
/** The play of one side: the message the token is on (`at`; `n` once the last has been crossed; none at rest), going on by itself
 *  or stepped by hand. `phase`: 0 at a message's start, 1 once it is drawing. */
function usePlay(n: number, key: string) {
  const [run, set] = useState<Run>({ playing: false, shake: 0 }),
    [phase, setPhase] = useState<0 | 1>(0)
  useEffect(() => set({ playing: false, shake: 0 }), [key])
  useEffect(() => {
    setPhase(0)
    if (run.at === undefined || run.at >= n) return
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setPhase(1)))
    return () => cancelAnimationFrame(f)
  }, [run.at, n])
  useEffect(() => {
    if (!run.playing || run.at === undefined) return
    const t = setTimeout(
      () =>
        set((c) =>
          !c.playing || c.at === undefined
            ? c
            : c.at + 1 >= n
              ? { at: n, playing: false, shake: c.shake + 1 }
              : { ...c, at: c.at + 1 },
        ),
      BEAT,
    )
    return () => clearTimeout(t)
  }, [run, n])
  return {
    at: run.at,
    phase,
    playing: run.playing,
    shake: run.shake,
    rest: () => set({ playing: false, shake: 0 }),
    toggle: () =>
      set((c) =>
        c.playing
          ? { ...c, playing: false }
          : c.at !== undefined && c.at < n
            ? { ...c, playing: true }
            : { at: 0, playing: true, shake: 0 },
      ),
    step: (by: 1 | -1) =>
      set((c) => {
        const at = c.at === undefined || c.at >= n ? (by > 0 ? 0 : n - 1) : c.at + by
        return at >= n
          ? { at: n, playing: false, shake: c.shake + 1 }
          : at < 0
            ? { playing: false, shake: 0 }
            : { at, playing: false, shake: 0 }
      }),
  }
}

export type FlowProps = {
  /** asks the agent to write the card again (its own diagram comes with it): what the sketch mark does when clicked */
  draw?: { run: () => unknown; pending?: boolean; error?: string }
  drawCost?: string
  flow: Picture
  sketch: boolean
  w: number
  y: number
  mode: 'comfortable' | 'compact' | 'dense'
  tight: boolean
  /** the id of the card's node a message stands for (its `step`), and the cover its step has */
  nodeOf: (m: Msg) => { id: string; cover?: Cover } | undefined
  card: (m: Msg, side: Side, nodeId?: string) => ReactNode
  lit: string[]
  pinned?: string
  /** drawn only (the peek): nothing to point at, no play */
  still?: boolean
  onHot: (id?: string) => void
  onPin: (id: string, dx: number) => void
}

export function Flow(p: FlowProps) {
  const { flow, w, y, mode, tight } = p
  const [side, setSide] = useState<Side>('now')
  const has = !!flow.before?.length
  const shown: Side = side === 'before' && has ? 'before' : 'now'
  const key = JSON.stringify(flow)
  useEffect(() => setSide('now'), [key])
  const geo = useMemo(
    () =>
      geoOf(flow, w, mode, tight, (sd, i) =>
        (sd === 'now' ? flow.now : (flow.before ?? []))[i] &&
        p.nodeOf((sd === 'now' ? flow.now : flow.before!)[i])?.cover
          ? 14
          : 0,
      ),
    [flow, w, mode, tight],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const n = geo.side[shown].msgs.length
  const play = usePlay(n, `${key}|${shown}`)
  const ref = useRef<HTMLDivElement>(null)
  const done = play.at !== undefined && play.at >= n
  const on = play.at !== undefined && play.at < n
  const live = play.at !== undefined // the play is on (or has just ended): no card opens

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('textarea, input')) return
    const by = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, 1 | -1>)[e.key]
    if (by) {
      e.preventDefault()
      e.stopPropagation()
      play.step(by)
    } else if (e.key === 'Escape' && live) {
      e.preventDefault()
      e.stopPropagation()
      play.rest()
    } else if (e.key === ' ' && e.target === ref.current) {
      e.preventDefault()
      e.stopPropagation()
      play.toggle()
    }
  }
  const pick = (to: Side) => {
    if (to !== shown && (to === 'now' || has)) {
      setSide(to)
      play.rest()
    }
  }
  const cur = on ? geo.side[shown].msgs[play.at!] : undefined
  const seen = new Set<string>()
  const layer = (sd: Side) => {
    const g = geo.side[sd],
      active = sd === shown
    const msgs = sd === 'now' ? flow.now : (flow.before ?? [])
    return (
      <div
        key={sd}
        className="pf-layer"
        data-side={sd}
        data-on={active ? '' : undefined}
        aria-hidden={active ? undefined : true}
      >
        {g.msgs.map((it) => {
          const m = msgs[it.i],
            node = p.nodeOf(m),
            st = !active
              ? 'done'
              : play.at === undefined || it.i < play.at || done
                ? 'done'
                : it.i === play.at
                  ? play.phase
                    ? 'draw'
                    : 'pre'
                  : 'hidden'
          const first = !!node && active && !seen.has(node.id) && (seen.add(node.id), true)
          const dx = Math.max(0, Math.round(w - (it.hit.x + it.hit.w)))
          const style = {
            left: it.hit.x,
            top: it.rowY,
            width: it.hit.w,
            height: geo.row,
            '--pp-dx': `${dx}px`,
          } as CSSProperties
          const lab = { left: it.label.x - it.hit.x, width: it.label.w, textAlign: it.label.align } as CSSProperties
          const words = (
            <span className="pf-say" data-mark={m.mark} data-st={st} style={lab}>
              {it.label.text}
              {node?.cover && sd === 'now' && (
                <i className="pf-cover" data-cover={node.cover} aria-hidden>
                  {node.cover === 'tested' ? <Shield strokeWidth={2.25} /> : <Circle strokeWidth={2} />}
                </i>
              )}
            </span>
          )
          const aria = `${geo.actors[m.from].name}${m.from === m.to ? '' : ` to ${geo.actors[m.to].name}`}: ${m.say}${m.end ? `, ${m.end}` : ''}${sd === 'before' ? ' (before)' : ''}${m.mark === 'bad' ? ', where it went wrong' : m.mark ? `, ${m.mark}` : ''}`
          if (!active || p.still)
            return (
              <span key={it.i} className="pf-msg" data-mark={m.mark} style={style}>
                {words}
              </span>
            )
          return (
            <span key={it.i} className="contents" style={{ '--pp-dx': `${dx}px` } as CSSProperties}>
              <HoverCard
                side={it.i < Math.ceil(n / 2) ? 'bottom' : 'top'}
                align="end"
                off
                card={p.card(m, sd, node?.id)}
              >
                <Btn
                  variant="ghost"
                  size="sm"
                  className="pf-msg"
                  data-mark={m.mark}
                  data-id={first ? node!.id : undefined}
                  data-lit={node && p.lit.includes(node.id) ? '' : undefined}
                  data-pinned={node && p.pinned === node.id ? '' : undefined}
                  style={style}
                  aria-label={aria}
                  disabled={live}
                  aria-expanded={node ? p.pinned === node.id : undefined}
                  onPointerEnter={() => p.onHot(node?.id)}
                  onPointerLeave={() => p.onHot(undefined)}
                  onFocus={() => p.onHot(node?.id)}
                  onBlur={() => p.onHot(undefined)}
                  onClick={() => node && p.onPin(node.id, dx)}
                >
                  {words}
                </Btn>
              </HoverCard>
            </span>
          )
        })}
        {g.end && (
          <span
            className="pf-end"
            data-bad={g.end.bad ? '' : undefined}
            data-st={!active || play.at === undefined || done ? 'done' : 'hidden'}
            style={{ top: geo.endY + 2, left: 10, right: 10 }}
          >
            <i
              key={`${sd}${play.shake}`}
              className="pf-end-i"
              data-noshift=""
              data-shake={g.end.bad && done ? '' : undefined}
              aria-hidden
            >
              {g.end.bad ? <X strokeWidth={2.5} /> : <Check strokeWidth={2.5} />}
            </i>
            <span>{g.end.text}</span>
          </span>
        )}
      </div>
    )
  }
  return (
    <div
      ref={ref}
      className="pf"
      role="group"
      tabIndex={p.still ? undefined : 0}
      aria-label="How it works. Space plays it, the arrow keys step through it"
      onKeyDown={p.still ? undefined : onKey}
      data-still={p.still ? '' : undefined}
      data-mode={mode}
      data-live={live ? '' : undefined}
      style={{ transform: `translate(0, ${y}px)`, width: w, height: geo.h }}
    >
      <div className="pf-head" style={{ height: geo.head }}>
        {has ? (
          <span className="pf-switch" role="radiogroup" aria-label="Before or now">
            {(['before', 'now'] as const).map((s) => (
              <Btn
                key={s}
                variant="ghost"
                size="sm"
                role="radio"
                aria-checked={shown === s}
                aria-disabled={s === 'before' && !has ? true : undefined}
                data-on={shown === s ? '' : undefined}
                data-off={s === 'before' && !has ? '' : undefined}
                onClick={() => pick(s)}
              >
                {s === 'before' ? 'Before' : 'Now'}
              </Btn>
            ))}
          </span>
        ) : (
          <span className="pf-only">Now</span>
        )}
        {p.sketch &&
          (p.draw && !p.still ? (
            <Btn
              variant="ghost"
              size="sm"
              icon={Pencil}
              act={p.draw as never}
              why="none"
              className="pf-sketch pf-sketch-btn"
              data-icon={w < 300 ? '' : undefined}
              tip={`A sketch drawn from the steps. Click to have the agent draw its own${p.drawCost ? ` · ${p.drawCost}` : ''}`}
              tipSide="bottom"
              onClick={() => void p.draw!.run()}
            >
              {w < 300 ? null : 'Sketch'}
            </Btn>
          ) : (
            <Tip
              focusable
              side="bottom"
              align="start"
              text="A sketch drawn from the steps. The agent’s own diagram arrives with its next update."
              className="pf-sketch-tip"
            >
              <span className="pf-sketch" data-icon={w < 300 ? '' : undefined}>
                {w < 300 ? <Pencil aria-label="sketch" strokeWidth={2} /> : 'sketch'}
              </span>
            </Tip>
          ))}
        {!p.still && (
          <Btn
            variant="quiet"
            size="sm"
            icon={play.playing ? Pause : Play}
            className="pf-play"
            data-live={live ? '' : undefined}
            aria-label={play.playing ? 'Pause' : `Play ${shown === 'before' ? 'the old way' : 'the new way'}`}
            onClick={play.toggle}
          >
            {play.playing ? 'Pause' : 'Play'}
          </Btn>
        )}
      </div>
      <div
        className="pf-actors"
        data-narrow={geo.narrow ? '' : undefined}
        style={{ top: geo.top - geo.chip - 4, height: geo.chip }}
      >
        {geo.actors.map((a) => {
          const chip = (
            <span className="pf-actor" style={{ left: a.x - a.w / 2, width: a.w }}>
              <span>{a.text}</span>
            </span>
          )
          return a.short || a.cut ? (
            <Tip key={a.name} focusable side="bottom" text={a.name} className="pf-actor-tip">
              {chip}
            </Tip>
          ) : (
            <span key={a.name} className="contents">
              {chip}
            </span>
          )
        })}
      </div>
      <svg className="pf-lines" width={w} height={geo.h} aria-hidden>
        {geo.actors.map((a) => (
          <line key={a.name} className="pf-life" x1={a.x} x2={a.x} y1={geo.top - 4} y2={geo.endY} />
        ))}
        {(['before', 'now'] as const).map((sd) => (
          <g key={sd} className="pf-set" data-side={sd} data-on={sd === shown ? '' : undefined}>
            {geo.side[sd].msgs.map((it) => {
              const m = it.msg,
                st =
                  sd !== shown || play.at === undefined || it.i < play.at || done
                    ? 'done'
                    : it.i === play.at
                      ? play.phase
                        ? 'draw'
                        : 'pre'
                      : 'hidden'
              return <path key={it.i} className="pf-arrow" pathLength={1} d={it.path} data-mark={m.mark} data-st={st} />
            })}
            {geo.side[sd].loop && (
              <path
                className="pf-arrow pf-loop"
                pathLength={1}
                d={geo.side[sd].loop}
                data-mark="bad"
                data-st={sd !== shown || play.at === undefined || done ? 'done' : 'hidden'}
              />
            )}
          </g>
        ))}
      </svg>
      {(['before', 'now'] as const).map(layer)}
      {cur && <Token it={cur} phase={play.phase} />}
    </div>
  )
}

/** The token: a dot that starts at an arrow's tail and rides to its head as the arrow draws itself (transform alone). */
function Token({ it, phase }: { it: Item; phase: 0 | 1 }) {
  const x = phase ? it.x2 : it.x1
  return (
    <span
      className="pf-tok"
      data-noshift=""
      data-go={phase ? '' : undefined}
      style={{ transform: `translate(${x - 4}px, ${it.y - 4}px)` }}
      aria-hidden
    />
  )
}

export type { Geo }
