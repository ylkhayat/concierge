// The parts of the Standup board: a panel per column (its title and count, a "+" that opens one add field, rows of one
// line, your own lines), the written summary's body, and the month calendar. A panel keeps its place and size whatever
// it holds: rows scroll inside it, the page does not.
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CirclePlay,
  CircleX,
  Eye,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  Hourglass,
  MessageSquare,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Rocket,
  ThumbsUp,
  TriangleAlert,
  User,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { dayOf } from '../../components/Standup.tsx'
import { Button, IconButton } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Tip } from '../../design/Tip.tsx'
import { PaneHead } from '../kit/Panes.tsx'
import { hide } from '../../design/pop.ts'
import { hrefOf, linkTo } from '../../links.ts'
import { ago } from '../../time.ts'
import type { Written } from '../../../server/store.ts'
import { groupReasons, MARK_WORDS, type Line, type Mark, type Part } from './standupDays.ts'

const ICON: Record<Mark, LucideIcon> = {
  merged: GitMerge,
  opened: GitPullRequest,
  reviewed: Eye,
  approved: ThumbsUp,
  closed: GitPullRequestClosed,
  feedback: MessageSquare,
  shipped: Rocket,
  asked: CircleHelp,
  wall: TriangleAlert,
  progress: CircleDot,
  done: CircleCheck,
  question: CircleHelp,
  answer: CircleHelp,
  ci: CircleX,
  waiting: Hourglass,
  threads: MessageSquare,
  tend: GitPullRequest,
  continue: CirclePlay,
  pickup: RotateCcw,
  start: Play,
  review: Eye,
}
const TONE: Record<Part, string> = { did: 'text-fg-3', blockers: 'text-fail-text', next: 'text-fg-3' }

/** One ticket on one line (36px): its title and its reference; the pin takes the reference's place on hover or focus. Why it is
 *  here is the label over it (no tooltip: one covered the rows next to it). A link; Space picks it. */
function Row({
  line,
  picked,
  onOpen,
  onPick,
}: {
  line: Line
  picked: boolean
  onOpen: () => void
  onPick: () => void
}) {
  return (
    <li className="group/row relative">
      <a
        {...linkTo(hrefOf('ticket', line.id), onOpen)}
        data-nav
        data-line={line.id}
        aria-label={`${line.id} ${line.title}, ${line.what}${picked ? ', to talk about' : ''}`}
        onKeyDown={(e) => {
          if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault()
            onPick()
          }
        }}
        className={`flex h-row-md min-w-0 items-center gap-2 rounded-ctl px-2 outline-offset-0 ${picked ? 'sel-row' : 'hov'}`}
      >
        {/* the reference follows its title: the eye does not cross a wide column to find it; the project is its tip */}
        <span className="min-w-0 truncate text-small text-fg-1">{line.title || line.id}</span>
        <span
          className={`shrink-0 group-hover/row:opacity-0 group-focus-within/row:opacity-0 ${picked ? 'opacity-0' : ''}`}
        >
          {line.project ? (
            <Tip text={line.project} side="top" focusable>
              <span className="font-mono text-meta text-fg-4">{line.id}</span>
            </Tip>
          ) : (
            <span className="font-mono text-meta text-fg-4">{line.id}</span>
          )}
        </span>
        <span className="flex-1" />
      </a>
      <IconButton
        size="sm"
        icon={picked ? PinOff : Pin}
        label={picked ? 'Not talking about it' : 'Talk about this'}
        aria-pressed={picked}
        onClick={onPick}
        className={`absolute right-1 top-1/2 -translate-y-1/2 focus-visible:opacity-100 pointer-coarse:opacity-100 ${picked ? 'text-accent-text' : 'opacity-0 group-hover/row:opacity-100'}`}
      />
    </li>
  )
}

/** Your own line: the same one line, a person for its icon. */
const Own = ({ text, onRemove }: { text: string; onRemove: () => void }) => (
  <li className="group/own flex h-row-md items-center gap-2 pl-2 pr-1">
    <User aria-hidden className="size-3.5 shrink-0 text-fg-4" />
    <span className="min-w-0 flex-1 truncate text-small text-fg-1">{text}</span>
    <IconButton
      size="sm"
      icon={X}
      label={`Remove: ${text}`}
      onClick={onRemove}
      className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/own:opacity-100 pointer-coarse:opacity-100"
    />
  </li>
)

/** The one field a "+" opens at the top of its panel: Enter adds (and keeps it open for the next), Esc or leaving it empty closes it. */
function AddField({
  placeholder,
  onAdd,
  onClose,
}: {
  placeholder: string
  onAdd: (line: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v) {
      onAdd(v)
      setDraft('')
    }
  }
  return (
    <div className="flex h-row-md shrink-0 items-center px-2">
      <input
        data-autofocus
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={300}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add()
          else if (e.key === 'Escape') {
            e.stopPropagation()
            onClose()
          }
        }}
        onBlur={() => {
          if (!draft.trim()) onClose()
        }}
        className="h-ctl-md min-w-0 flex-1 rounded-ctl bg-fill px-2 text-small text-fg-1 outline-none placeholder:text-fg-4"
      />
    </div>
  )
}

/** Rows that scroll inside their panel: a thin scrollbar and a fade at the edge that has more. */
function Scroller({ children, fresh }: { children: ReactNode; fresh: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ above: false, below: false })
  const look = () => {
    const e = box.current
    if (e) setEdge({ above: e.scrollTop > 1, below: e.scrollTop + e.clientHeight < e.scrollHeight - 1 })
  }
  useEffect(() => {
    const e = box.current
    if (!e) return
    look()
    const ro = new ResizeObserver(look)
    ro.observe(e)
    if (e.firstElementChild) ro.observe(e.firstElementChild)
    return () => ro.disconnect()
  }, [fresh]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={box}
      onScroll={look}
      data-above={edge.above || undefined}
      data-below={edge.below || undefined}
      className="sd-scroll min-h-0 flex-1 overflow-y-auto"
    >
      {children}
    </div>
  )
}

/** The shape of rows while the facts are read. */
const Reading = ({ rows }: { rows: number }) => (
  <ul aria-busy="true" aria-label="Reading">
    {Array.from({ length: rows }, (_, i) => (
      <li key={i} className="flex h-row-md items-center gap-2 px-2">
        <span className="size-3.5 shrink-0 rounded-chip bg-fill" />
        <span className="h-3 rounded-chip bg-fill" style={{ width: `${[62, 48, 70][(i + rows) % 3]}%` }} />
      </li>
    ))}
  </ul>
)

/**
 * One column of the board. `lines` is undefined while the facts are read. A column with a `quiet` line (a day that has
 * passed knows no blockers and no plan) says only that. Its title row never changes size: the count is large, "+" adds a line.
 */
export function Panel({
  part,
  index,
  title,
  none,
  add,
  lines,
  mine,
  picks,
  quiet,
  error,
  active,
  adding,
  onAdding,
  onOpen,
  onPick,
  onAdd,
  onRemove,
}: {
  part: Part
  index: number
  title: string
  none: string
  add: string
  lines?: Line[]
  mine: string[]
  picks: Set<string>
  quiet?: string
  /** the read failed: said in the first column, with its way out */
  error?: ReactNode
  /** narrow: only the chosen column is shown */
  active: boolean
  adding: boolean
  onAdding: (on: boolean) => void
  onOpen: (id: string) => void
  onPick: (id: string) => void
  onAdd: (line: string) => void
  onRemove: (i: number) => void
}) {
  const reasons = groupReasons(lines ?? [])
  const rows = reasons.flatMap((r) => r.lines)
  const count = rows.length + mine.length
  const talk = rows.filter((l) => picks.has(l.id)).length
  const fail = part === 'blockers' && rows.length > 0
  return (
    <section
      aria-label={title}
      data-col={index}
      className={`sd-col ${active ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-col`}
    >
      <PaneHead
        end={
          <IconButton
            size="sm"
            icon={Plus}
            label="Add a line"
            onClick={() => onAdding(!adding)}
            aria-expanded={adding}
          />
        }
      >
        <span className="flex items-center gap-2">
          {fail && <Dot tone="fail" />}
          <span className="sd-title type-small font-medium text-fg-1">{title}</span>
          <span className="sd-title nums text-fg-3">{lines ? count : ''}</span>
          {talk > 0 && <span className="truncate text-accent-text">· {talk} picked</span>}
        </span>
      </PaneHead>
      {adding && <AddField placeholder={add} onAdd={onAdd} onClose={() => onAdding(false)} />}
      <Scroller fresh={`${lines ? count : 'r'}${quiet ?? ''}${adding}`}>
        {error ? (
          <div className="px-2 py-3">{error}</div>
        ) : !lines ? (
          <Reading rows={part === 'did' ? 6 : part === 'blockers' ? 2 : 4} />
        ) : quiet ? (
          <p className="px-2 py-3 text-small text-fg-4">{quiet}</p>
        ) : (
          <div className="standup-in px-2 pb-2">
            {reasons.map((r) => {
              const Icon = ICON[r.mark]
              return (
                <section key={r.mark} aria-label={MARK_WORDS[r.mark]}>
                  <h3 className="flex h-row-sm items-center gap-2 px-2 text-meta font-medium text-fg-3">
                    <Icon
                      aria-hidden
                      className={`size-3.5 shrink-0 ${part === 'blockers' ? TONE[part] : 'text-fg-3'}`}
                    />
                    <span className="truncate">{MARK_WORDS[r.mark]}</span>
                    <span className="nums text-fg-4">{r.lines.length}</span>
                  </h3>
                  <ul>
                    {r.lines.map((l) => (
                      <Row
                        key={`${l.id}:${l.mark}`}
                        line={l}
                        picked={picks.has(l.id)}
                        onOpen={() => onOpen(l.id)}
                        onPick={() => onPick(l.id)}
                      />
                    ))}
                  </ul>
                </section>
              )
            })}
            {mine.length > 0 && (
              <ul>
                {mine.map((x, i) => (
                  <Own key={`${i}:${x}`} text={x} onRemove={() => onRemove(i)} />
                ))}
              </ul>
            )}
            {!count &&
              (part === 'blockers' ? (
                <p className="flex items-center gap-2 px-2 py-3 text-small text-fg-3">
                  <Check aria-hidden className="size-4 text-ok-text" />
                  {none}
                </p>
              ) : (
                <p className="px-2 py-3 text-small text-fg-4">{none}</p>
              ))}
          </div>
        )}
      </Scroller>
    </section>
  )
}

const TICKET = /(\b[A-Z]{2,5}-\d+\b)/
/** One line of the written text: a bullet, or a short heading; a ticket id opens that ticket. */
function Said({ text, onOpen }: { text: string; onOpen: (id: string) => void }) {
  const item = /^\s*[-•]\s+(.*)$/.exec(text)
  const body = (item ? item[1] : text).split(TICKET).map((x, j) =>
    /^[A-Z]{2,5}-\d+$/.test(x) ? (
      <Button
        key={j}
        variant="ghost"
        size="sm"
        onClick={() => onOpen(x)}
        className="-my-1 h-auto px-1 py-0 font-mono text-meta font-semibold text-fg-1 hover:text-accent-text"
      >
        {x}
      </Button>
    ) : (
      x
    ),
  )
  return item ? (
    <p className="flex gap-2 pl-1">
      <span className="text-fg-4">•</span>
      <span className="min-w-0">{body}</span>
    </p>
  ) : (
    <p className="pt-1 font-semibold first:pt-0">{body}</p>
  )
}

/** The written summary, for its dialog: the text and when it was written, or a skeleton while it is written. */
export function SummaryBody({
  w,
  reading,
  writing,
  past,
  onOpen,
}: {
  w?: Written & { stale: boolean }
  reading: boolean
  writing: boolean
  past: boolean
  onOpen: (id: string) => void
}) {
  const lines = (w?.text ?? '').split('\n').filter((x) => x.trim())
  const when = w && new Date(w.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    // (one box for the three: being read or written, written, not written. It is as tall as the lines on their way)
    <Slot
      state={reading || writing ? 'loading' : w ? 'ready' : 'empty'}
      loading={
        <div aria-busy="true" aria-label={writing ? 'Writing' : 'Reading'} className="space-y-2.5 pt-1">
          {[92, 78, 86, 64, 80, 70].map((x, i) => (
            <span key={i} className="block h-3.5 rounded-chip bg-fill" style={{ width: `${x}%` }} />
          ))}
        </div>
      }
      empty={
        <p className="text-small text-fg-3">
          {past ? 'Not written for this day' : 'Not written yet. It writes itself at 07:00.'}
        </p>
      }
    >
      {w && (
        <>
          <p className="h-5 truncate text-meta leading-5 text-fg-4">
            {w.stale ? 'Out of date' : `${when} · ${ago(w.at, Date.now())}`}
            {w.costUsd ? ` · $${w.costUsd.toFixed(w.costUsd < 0.01 ? 3 : 2)}` : ''}
          </p>
          <div className="space-y-1 pt-2 text-small leading-relaxed text-fg-1">
            {lines.map((l, i) => (
              <Said key={i} text={l} onOpen={onOpen} />
            ))}
          </div>
        </>
      )}
    </Slot>
  )
}

const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** The month: pick the day whose standup to read. A dot is how much happened that day; weekends are quiet, days to come are off. */
export function DayPicker({
  day,
  today,
  busy,
  onPick,
}: {
  day: string
  today: string
  busy: Record<string, number>
  onPick: (day: string) => void
}) {
  const [month, setMonth] = useState(() => {
    const d = dayOf(day)
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const first = (month.getDay() + 6) % 7 // weeks start on Monday
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [
    ...Array(first).fill(null),
    ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
  ]
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const last = dayOf(today)
  return (
    <div className="px-3 py-2">
      <div className="flex h-8 items-center justify-between">
        <Button variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" onClick={() => shift(-1)} />
        <span className="text-small font-semibold text-fg-1">
          {month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon={ChevronRight}
          label="Next month"
          onClick={() => shift(1)}
          disabled={month.getFullYear() * 12 + month.getMonth() >= last.getFullYear() * 12 + last.getMonth()}
        />
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span
            key={i}
            className={`flex h-6 items-center justify-center text-micro font-semibold ${i > 4 ? 'text-fg-4' : 'text-fg-3'}`}
          >
            {d}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} />
          const k = key(d),
            n = busy[k] ?? 0,
            on = k === day,
            rest = d.getDay() % 6 === 0
          return (
            <Button
              key={k}
              variant="ghost"
              disabled={k > today}
              aria-pressed={on}
              label={`${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${n ? `, ${n} thing${n === 1 ? '' : 's'} done` : ''}`}
              onClick={(e) => {
                hide(e.currentTarget.closest<HTMLElement>('[popover]'))
                onPick(k)
              }}
              className={`mx-auto flex size-9 flex-col items-center justify-center rounded-ctl px-0 py-0 text-small tabular-nums disabled:cursor-not-allowed disabled:opacity-30 ${on ? 'bg-accent text-on-accent font-semibold' : k === today ? 'font-semibold text-accent-text hov' : rest ? 'text-fg-4 hov' : 'text-fg-2 hov'}`}
            >
              {d.getDate()}
              <span
                className={`mt-0.5 size-1 rounded-full ${n ? (on ? 'bg-on-accent' : 'bg-accent') : 'bg-transparent'}`}
              />
            </Button>
          )
        })}
      </div>
    </div>
  )
}
