// The plan on the dotted board, as a pull request's change is: the goal on top, each stream a box with its tickets
// under it, the plans it waits for on the left and the plans that wait for it on the right. The ground scrolls when the room is short and hover
// moves nothing. A press on a ticket or a stream opens it (the inspector); a stream's Ask puts one question about it
// to the planner; a tied plan opens that plan.
import { CheckCircle2, Circle, CircleDot, HelpCircle, MessageCircleQuestion, Target } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { boardOf, CHIP_H, layoutBoard, skeletonBoard, type BoardTicket, type Rect } from './planBoard.ts'
import { openPlan } from './ties.tsx'
import './planboard.css'

const at = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h })
const MARK = { done: CheckCircle2, going: CircleDot, todo: Circle }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function Ticket({
  t,
  lines,
  on,
  onSelect,
}: {
  t: BoardTicket
  lines: number
  on: boolean
  onSelect: (id: string) => void
}) {
  const Icon = t.refine ? HelpCircle : MARK[t.state]
  return (
    <li style={{ height: lines * 18 + 8 }}>
      <Button variant="ghost" size="sm" onClick={() => onSelect(t.id)} aria-pressed={on} className="pb-ticket">
        <Icon aria-hidden data-state={t.refine ? 'refine' : t.state} className="mt-0.5 size-3.5 shrink-0" />
        <span className="pb-clamp" style={{ '--lines': lines } as React.CSSProperties}>
          {t.title}
        </span>
      </Button>
    </li>
  )
}

export function PlanBoard({
  p,
  later,
  selected,
  onSelect,
  onAsk,
  asking,
}: {
  p: Plan
  /** the stream cut work sits under: left off the board */ later?: string
  selected?: string
  onSelect: (id: string) => void
  /** one quick question about a stream (answered at once, the planner not started); none where it can't be asked */
  onAsk?: (text: string, about: string) => void
  /** the stream whose question is being answered */ asking?: string
}) {
  const ground = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ground.current
    if (!el) return
    const read = () =>
      setArea((a) =>
        a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight },
      )
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const model = useMemo(() => boardOf(p, later), [p, later])
  const laid = useMemo(() => (area.w ? layoutBoard(model, area) : undefined), [model, area])
  // the chat box lies over the foot of the ground: what would end behind it scrolls clear of it instead (--dock-h 100 and 16)
  const drawn = laid ? (laid.content + 116 > area.h ? laid.content + 116 : laid.height) : 0
  const total = model.streams.reduce((n, s) => n + s.tickets.length, 0),
    done = model.streams.reduce((n, s) => n + s.done, 0)
  return (
    <div ref={ground} className="pb-ground" aria-label="The plan as a board">
      {laid && (
        <>
          <div aria-hidden style={{ height: drawn }} />
          <svg aria-hidden className="pb-wires" width={area.w} height={drawn}>
            {laid.wires.map((w) => (
              <path key={w.id} d={w.d} />
            ))}
          </svg>
          {[...laid.before, ...laid.after].map((t) => (
            <Button
              key={t.id}
              variant="ghost"
              onClick={() => openPlan(t.id)}
              style={at(t)}
              className="pb-box pb-tied"
              data-chip={t.h === CHIP_H ? '' : undefined}
              label={`${cap(t.says)} ${t.title}: open it`}
            >
              <span className="pb-says">{cap(t.says)}</span>
              <span className="pb-name">{t.title}</span>
            </Button>
          ))}
          <div style={at(laid.goal)} className="pb-box pb-goal">
            <Target aria-hidden className="size-4 shrink-0 text-accent-text" />
            <span className="pb-name pb-clamp flex-1" style={{ '--lines': 2 } as React.CSSProperties}>
              {model.goal.title}
            </span>
            <span className="pb-count">
              {done}/{total}
            </span>
          </div>
          {laid.streams.map((s) => (
            <section
              key={s.id || 'loose'}
              style={at(s)}
              className="pb-box pb-stream"
              data-on={selected === s.id || undefined}
            >
              <header style={{ height: 30 + (s.nameLines - 1) * 18 }}>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!s.id}
                  onClick={() => onSelect(s.id)}
                  className="pb-stream-name"
                >
                  <span className="pb-clamp" style={{ '--lines': s.nameLines } as React.CSSProperties}>
                    {s.name}
                  </span>
                </Button>
                {onAsk && s.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="pb-ask"
                    icon={MessageCircleQuestion}
                    label={`A quick answer about ${s.name}`}
                    busy={asking === s.id}
                    disabled={!!asking && asking !== s.id}
                    onClick={() =>
                      onAsk(`What does "${s.name}" deliver, in what order, and what is still open or risky?`, s.id)
                    }
                  />
                )}
              </header>
              {s.tickets.length > 0 && (
                <p className="pb-meta">
                  <span
                    className="pb-bar"
                    style={{ '--done': s.tickets.length ? s.done / s.tickets.length : 0 } as React.CSSProperties}
                  />
                  <span>
                    {s.done}/{s.tickets.length}
                    {s.points ? ` · ${s.points} pt` : ''}
                  </span>
                </p>
              )}
              <ul>
                {s.tickets.slice(0, s.rows).map((t, i) => (
                  <Ticket key={t.id} t={t} lines={s.lines[i]} on={selected === t.id} onSelect={onSelect} />
                ))}
                {s.more > 0 && <li className="pb-more">+{s.more} more</li>}
                {!s.tickets.length && <li className="pb-more">No tickets yet</li>}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  )
}

/** The ground of a plan on its way: the goal and the first cards, still, where the real ones will be (the same columns). */
export function BoardSkeleton() {
  const ground = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ground.current
    if (!el) return
    const read = () => setW(el.clientWidth)
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const sk = w ? skeletonBoard({ w }) : undefined
  return (
    <div ref={ground} className="pb-ground" aria-busy="true" aria-label="The plan is being drawn">
      {sk && (
        <>
          <div style={at(sk.goal)} className="pb-box pb-goal">
            <span className="skel-bar h-3 w-1/2" />
          </div>
          {sk.cards.map((c, i) => (
            <div key={i} style={at(c)} className="pb-box pb-skeleton-card">
              <span className="skel-bar h-3 w-2/3" />
              <span className="skel-bar h-3 w-1/3" />
              <span className="skel-bar h-3 w-5/6" />
              <span className="skel-bar h-3 w-3/4" />
            </div>
          ))}
        </>
      )}
    </div>
  )
}
