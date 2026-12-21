// The planner's Tickets level in the new design: a table read across. One line per ticket: its name, a slim bar on a
// week grid, then its points, who has it and when it lands, each in its own column at the right. Each stream is a
// header line carrying its totals; a click folds it. No curves: the Board shows how the streams feed the goal.
import { ChevronRight, CircleHelp } from 'lucide-react'
import { useMemo, useRef } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { Tip } from '../design/Tip.tsx'
import { useBoxWidth } from '../next/kit/PageHead.tsx'
import { planStream, type Slot } from '../planStream.ts'
import { DAY, fmt } from './shared.tsx'

const WEEK = 7 * DAY
const hue = (i: number) => (200 + i * 53) % 360 // as the map (PlanStream.tsx): each stream keeps its colour
const ink = (h: number, a = 1) => `oklch(0.72 0.12 ${h} / ${a})`
// a row is a kit button laid out as the table's row (its own look centres its content: the grid wins here)
const ROW = '!grid w-full !justify-stretch rounded-none !px-5 text-left font-normal'
// name (280px at least: it is what is read) · timeline (only from 900px of table, so the names keep their room) · points · (who, when anyone has a ticket) · lands
const NAME = 'minmax(17.5rem,1fr)'
const LINE = 'minmax(8rem,1.4fr)'
const template = (line: boolean, who: boolean) =>
  [NAME, line && LINE, '2.5rem', who && '6rem', '3.75rem'].filter(Boolean).join(' ')
const LINE_FROM = 900

export function TicketTable({
  p,
  people,
  pace,
  selected,
  onSelect,
  open,
  onToggle,
}: {
  p: Plan
  people: number
  pace: number
  selected?: string
  onSelect: (id?: string) => void
  open: Set<string>
  onToggle: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(box)
  const s = useMemo(() => planStream(p.nodes, p.links, people, pace), [p.nodes, p.links, people, pace])
  const byId = useMemo(() => new Map(p.nodes.map((n) => [n.id, n])), [p.nodes])
  const heads = p.nodes.filter((n) => n.kind === 'epic' || n.kind === 'milestone').map((n) => n.id)
  const hueOf = (id: string) => hue(heads.includes(id) ? heads.indexOf(id) : heads.length)
  const at = (id: string) => {
    const i = p.nodes.findIndex((n) => n.id === id)
    return i < 0 ? 1e9 : i
  }
  const streams = [...s.streams].sort((a, b) => at(a.id) - at(b.id))
  const now = Date.now()
  const span = Math.max(1, Math.ceil(s.end)) // weeks shown: to the last ticket's end
  const pct = (w: number) => `${(Math.min(Math.max(w, 0), span) / span) * 100}%`
  // who has the tickets: a column only when anyone has one
  const anyWho = s.streams.some((st) => st.slots.some((x) => byId.get(x.id)?.assignee ?? x.who))
  const COLS = 'grid items-center gap-x-3'
  const line = width >= LINE_FROM
  const cols = { gridTemplateColumns: template(line, anyWho) }
  // the week labels: one about every 72px of the timeline (its share of the row), a week, two, four or eight apart
  const room = Math.max(1, ((width - 40) * (anyWho ? 0.38 : 0.45)) / 72)
  const every = [1, 2, 4, 8, 16].find((e) => span / e <= room) ?? 16
  const ticks = Array.from({ length: Math.floor(span / every) + 1 }, (_, i) => i * every)
  const grid = (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {ticks.map((w) => (
        <span key={w} className="absolute inset-y-0 w-px bg-line/60" style={{ left: pct(w) }} />
      ))}
    </span>
  )
  const bar = (x: Pick<Slot, 'start' | 'end' | 'done' | 'started'>, h: number, thick: boolean) => (
    <span className="relative block h-7">
      {grid}
      <span
        className={`absolute top-1/2 -translate-y-1/2 rounded-full ${thick ? 'h-2' : 'h-1'}`}
        style={{
          left: pct(x.start),
          width: `max(0.375rem, calc(${pct(x.end)} - ${pct(x.start)}))`,
          background: ink(h, x.done ? 1 : x.started ? 0.85 : thick ? 0.3 : 0.55),
          boxShadow: x.started && !x.done ? `0 0 0 1.5px ${ink(h)}` : undefined,
        }}
      />
    </span>
  )
  const lands = (w: number) => fmt(now + w * WEEK)
  return (
    <div
      ref={box}
      role="table"
      aria-label="Every ticket, by stream"
      className="h-full min-h-0 overflow-y-auto pb-6 text-small"
    >
      {/* the weeks, over the timeline column; held at the top while the rows scroll */}
      <div role="row" style={cols} className={`${COLS} sticky top-0 z-1 h-9 border-b border-line bg-surface-2 px-5`}>
        <span role="columnheader" className="label text-fg-4">
          Ticket
        </span>
        {line && (
          <span role="columnheader" className="relative self-stretch" aria-label="When">
            {ticks.map((w) => (
              <span
                key={w}
                className={`absolute top-1/2 whitespace-nowrap text-meta ${w === 0 ? 'font-medium text-fg-2' : 'text-fg-4'}`}
                style={{ left: pct(w), transform: `translate(${w === 0 ? '0' : w === span ? '-100%' : '-50%'}, -50%)` }}
              >
                {w === 0 ? 'Today' : lands(w)}
              </span>
            ))}
          </span>
        )}
        <span role="columnheader" className="label text-right text-fg-4">
          Points
        </span>
        {anyWho && (
          <span role="columnheader" className="label text-fg-4">
            Who
          </span>
        )}
        <span role="columnheader" className="label text-right text-fg-4">
          Lands
        </span>
      </div>
      {streams.map((st) => {
        const h = hueOf(st.id),
          isOpen = open.has(st.id),
          left = st.slots.filter((x) => !x.done).length
        return (
          <div key={st.id} role="rowgroup" className="border-b border-line">
            <Button
              variant="ghost"
              role="row"
              aria-expanded={isOpen}
              onClick={() => onToggle(st.id)}
              style={cols}
              className={`${COLS} ${ROW} h-10`}
            >
              <span role="rowheader" className="flex min-w-0 items-center gap-2">
                <ChevronRight
                  aria-hidden
                  className={`size-3.5 shrink-0 text-fg-4 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                />
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: ink(h) }} />
                <span className="truncate font-semibold text-fg-1">{st.node?.short ?? st.title}</span>
                <span className="shrink-0 text-meta tabular-nums text-fg-4">
                  {st.slots.length - left}/{st.slots.length}
                </span>
              </span>
              {line && (
                <span role="cell">{bar({ start: st.start, end: st.end, done: false, started: false }, h, true)}</span>
              )}
              <span role="cell" className="text-right font-medium tabular-nums text-fg-1">
                {st.points}
              </span>
              {anyWho && <span role="cell" />}
              <span role="cell" className="text-right tabular-nums text-fg-2">
                {lands(st.end)}
              </span>
            </Button>
            {isOpen &&
              st.slots.map((x) => {
                const n = byId.get(x.id),
                  who = n?.assignee ?? x.who
                return (
                  <Button
                    key={x.id}
                    variant="ghost"
                    role="row"
                    aria-selected={selected === x.id}
                    onClick={() => onSelect(selected === x.id ? undefined : x.id)}
                    style={cols}
                    className={`${COLS} ${ROW} h-9 ${selected === x.id ? 'bg-fill' : ''}`}
                  >
                    <span role="rowheader" className="flex min-w-0 items-center gap-2 pl-5.5">
                      <span className={`truncate ${x.done ? 'text-fg-3 line-through' : 'text-fg-1'}`}>
                        {n?.short ?? n?.title ?? x.id}
                      </span>
                      {x.refine && (
                        <Tip text="Needs refining">
                          <CircleHelp aria-label="Needs refining" className="size-3.5 shrink-0 text-wait-text" />
                        </Tip>
                      )}
                      {n?.moscow && n.moscow !== 'must' && (
                        <Tip text="Nice to have">
                          <span className="shrink-0 text-meta text-fg-4">Nice</span>
                        </Tip>
                      )}
                    </span>
                    {line && <span role="cell">{bar(x, h, false)}</span>}
                    <span role="cell" className="text-right tabular-nums text-fg-2">
                      {x.sized ? '' : '~'}
                      {x.points}
                    </span>
                    {anyWho && (
                      <span
                        role="cell"
                        className={`truncate ${who === 'TBD' ? 'text-wait-text' : who ? 'text-fg-2' : 'text-fg-4'}`}
                      >
                        {who ?? 'Anyone'}
                      </span>
                    )}
                    <span role="cell" className="text-right tabular-nums text-fg-3">
                      {x.done ? 'Done' : lands(x.end)}
                    </span>
                  </Button>
                )
              })}
          </div>
        )
      })}
    </div>
  )
}
