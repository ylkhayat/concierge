// The parts of the Standup view: a section (Done, Blocked, Next) with its rows of one height, your own lines under them
// and the field that adds one, the written summary, and the month calendar. Everything has its final size before its
// data is in, so nothing moves when it arrives.
import { ChevronLeft, ChevronRight, Pin, PinOff, Plus, User, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { Written } from '../../../server/store.ts'
import { Button } from '../../design/Button.tsx'
import { hide } from '../../design/pop.ts'
import { hrefOf, linkTo } from '../../links.ts'
import { ago } from '../../time.ts'
import { dayOf } from '../../components/Standup.tsx'
import { groupLines, pickedWords, type Line, type Part } from './standupDays.ts'

/** The height of one row (two lines: the title, then the reference and what happened). */
const ROW = 'h-14'
const HEAD = 'label flex h-8 items-center gap-2 px-3'

/** One ticket: its title, under it the reference and what happened. A link to open it; Space picks it to talk about (or lets it go). */
function Row({ line, picked, tint, onOpen, onPick }: { line: Line; picked: boolean; tint: boolean; onOpen: () => void; onPick: () => void }) {
  return (
    <li className="group/row relative">
      {picked && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" />}
      <a {...linkTo(hrefOf('ticket', line.id), onOpen)} data-nav data-line={line.id} aria-label={`${line.id} ${line.title}, ${line.what}${picked ? ', to talk about' : ''}`}
         onKeyDown={(e) => { if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); onPick() } }}
         className={`flex ${ROW} min-w-0 flex-col justify-center rounded-ctl pl-3 pr-12 outline-offset-0 ${picked ? 'bg-accent-soft' : tint ? 'bg-fail/10 hover:bg-fail/15' : 'hov'}`}>
        <span className="block h-5 truncate text-body leading-5 font-medium text-fg-1">{line.title || line.id}</span>
        <span className="flex h-5 min-w-0 items-center gap-2 text-meta leading-5 text-fg-3">
          <span className="shrink-0 font-mono">{line.id}</span>
          <span className={`min-w-0 truncate ${tint && !picked ? 'text-fail-text' : ''}`}>{line.what}</span>
        </span>
      </a>
      <Button variant="ghost" size="sm" icon={picked ? PinOff : Pin} label={picked ? 'Not talking about it' : 'Talk about this'} aria-pressed={picked} tipSide="left"
              onClick={onPick} className={`absolute right-2 top-1/2 -translate-y-1/2 transition-opacity focus-visible:opacity-100 pointer-coarse:opacity-100 ${picked ? 'text-accent-text' : 'opacity-0 group-hover/row:opacity-100'}`} />
    </li>
  )
}

/** The final shape of a row while the facts are read. */
const Reading = ({ rows }: { rows: number }) => (
  <ul aria-busy="true" aria-label="Reading">
    {Array.from({ length: rows }, (_, i) => (
      <li key={i} className={`flex ${ROW} flex-col justify-center gap-2 px-3`}>
        <span className="block h-3.5 rounded-chip bg-fill" style={{ width: `${[64, 48, 72][(i + rows) % 3]}%` }} />
        <span className="block h-2.5 rounded-chip bg-fill" style={{ width: `${[30, 38, 26][(i + rows) % 3]}%` }} />
      </li>
    ))}
  </ul>
)

/** A field that adds a line of your own: always there, one height; Enter adds it. */
function AddLine({ placeholder, onAdd, field }: { placeholder: string; onAdd: (line: string) => void; field?: (el: HTMLInputElement | null) => void }) {
  const [draft, setDraft] = useState('')
  const add = () => { const v = draft.trim(); if (v) { onAdd(v); setDraft('') } }
  return (
    <div className="flex h-9 items-center gap-2 px-3">
      <Plus aria-hidden className="size-3.5 shrink-0 text-fg-4" />
      <input ref={field} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} maxLength={300} placeholder={placeholder} aria-label={placeholder}
             className="h-7 min-w-0 flex-1 rounded-chip bg-transparent px-1 text-small text-fg-1 outline-none placeholder:text-fg-4 focus-visible:bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent/50" />
    </div>
  )
}

/**
 * One part of the standup: its heading with the count (and how many are to talk about), its tickets under their
 * projects, a quiet line when it holds none, your own lines, and the field that adds one.
 */
export function Section({ part, name, none, add, lines, mine, reading, wait, picks, onOpen, onPick, onAdd, onRemove, field }: {
  part: Part; name: string; none: string; add: string
  /** undefined while the facts are read */
  lines?: Line[]
  mine: string[]
  /** how many rows the skeleton has */
  reading: number
  /** what it says instead of its lines (a past day knows no blockers and no plan) */
  wait?: string
  picks: Set<string>
  onOpen: (id: string) => void; onPick: (id: string) => void; onAdd: (line: string) => void; onRemove: (i: number) => void
  field?: (el: HTMLInputElement | null) => void
}) {
  const groups = groupLines(lines ?? [])
  const count = (lines?.length ?? 0) + mine.length
  const talk = (lines ?? []).filter((l) => picks.has(l.id)).length
  const fail = part === 'blockers' && (lines?.length ?? 0) > 0
  return (
    <section aria-label={name}>
      <h2 className={`${HEAD} ${fail ? 'text-fail-text' : 'text-fg-4'}`}>
        {name}<span className="tabular-nums font-normal">{lines ? count : ''}</span>
        {talk > 0 && <span className="font-normal normal-case tracking-normal text-accent-text">{pickedWords(talk)}</span>}
      </h2>
      {!lines ? <Reading rows={reading} /> : (
        <>
          {groups.map((g) => (
            <div key={g.name ?? 'side'}>
              <p className="flex h-7 items-center px-3 text-meta font-medium text-fg-4"><span className="truncate">{g.name ?? 'Side quests'}</span></p>
              <ul>{g.lines.map((l) => <Row key={l.id} line={l} picked={picks.has(l.id)} tint={fail} onOpen={() => onOpen(l.id)} onPick={() => onPick(l.id)} />)}</ul>
            </div>
          ))}
          {!groups.length && !mine.length && <p className="flex h-9 items-center px-3 text-small text-fg-4">{wait ?? none}</p>}
          {mine.length > 0 && (
            <ul>
              {mine.map((x, i) => (
                <li key={`${i}:${x}`} className="group/own flex h-9 items-center gap-2 pl-3 pr-2 text-small text-fg-1">
                  <User aria-hidden className="size-3.5 shrink-0 text-fg-4" />
                  <span className="min-w-0 flex-1 truncate">{x}</span>
                  <Button variant="ghost" size="sm" icon={X} label={`Remove: ${x}`} onClick={() => onRemove(i)} className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/own:opacity-100 pointer-coarse:opacity-100" />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <AddLine placeholder={add} onAdd={onAdd} field={field} />
    </section>
  )
}

const SHOWN = 3
const TICKET = /(\b[A-Z]{2,5}-\d+\b)/
/** One line of the written text: a bullet, or a short heading of its own; a ticket id opens that ticket. */
function Said({ text, onOpen, hide }: { text: string; onOpen: (id: string) => void; hide?: boolean }) {
  const item = /^\s*[-•]\s+(.*)$/.exec(text)
  const body = (item ? item[1] : text).split(TICKET).map((x, j) => (TICKET.test(x) && /^[A-Z]{2,5}-\d+$/.test(x)
    ? <Button key={j} variant="ghost" size="sm" onClick={() => onOpen(x)} className="-my-1 h-auto px-1 py-0 font-mono text-meta font-semibold text-fg-1 hover:text-accent-text">{x}</Button> : x))
  return item ? <p className={`flex gap-2 pl-1 ${hide ? 'hidden @7xl:flex' : ''}`}><span className="text-fg-4">•</span><span className="min-w-0">{body}</span></p>
    : <p className={`pt-1 font-semibold first:pt-0 ${hide ? 'hidden @7xl:block' : ''}`}>{body}</p>
}

/**
 * The standup in the model's words. Beside the column when there is room; narrower it is the first block, three lines
 * of it with a "Show all". Its height only changes when you write it or open it out.
 */
export function Summary({ w, reading, writing, past, empty, onWrite, onCopy, onOpen }: {
  w?: Written & { stale: boolean }
  reading: boolean; writing: boolean; past: boolean; empty: boolean
  onWrite: () => void; onCopy: () => void; onOpen: (id: string) => void
}) {
  const [all, setAll] = useState(false)
  const kept = useRef(6)
  const lines = (w?.text ?? '').split('\n').filter((x) => x.trim())
  if (lines.length) kept.current = Math.min(lines.length, 12)
  const when = w && new Date(w.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    <section aria-label="Written summary" className="card p-4">
      <div className="flex h-8 items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-small font-semibold text-fg-1">Written summary</h2>
        {w && !writing && <Button variant="ghost" size="sm" onClick={onCopy}>Copy</Button>}
        {w && !past && <Button variant="ghost" size="sm" busy={writing} onClick={onWrite} disabled={writing || empty} tip="Write it again from the facts as they are (a small model call)">Write again</Button>}
      </div>
      {/* narrow, the card is one height whatever it holds (three lines), so what is under it never moves; opened out, it is as tall as the text */}
      <div className={all ? '' : 'h-28 overflow-hidden @7xl:h-auto @7xl:overflow-visible'}>
      {reading ? (
        <div aria-busy="true" className="space-y-2 pt-2">{[88, 72, 80].map((x, i) => <span key={i} className="block h-3.5 rounded-chip bg-fill" style={{ width: `${x}%` }} />)}</div>
      ) : writing ? (
        <div aria-busy="true" aria-label="Writing" className="space-y-2 pt-2">{Array.from({ length: kept.current }, (_, i) => <span key={i} className="block h-3.5 rounded-chip bg-fill" style={{ width: `${[92, 78, 86, 64][i % 4]}%` }} />)}</div>
      ) : w ? (
        <>
          <p className="h-5 truncate text-meta leading-5 text-fg-4">
            {w.stale ? 'The facts moved on since it was written' : `Written ${when} · ${ago(w.at, Date.now())}`}{w.costUsd ? ` · $${w.costUsd.toFixed(w.costUsd < 0.01 ? 3 : 2)}` : ''}
          </p>
          <div className="space-y-1 pt-1 text-small leading-relaxed text-fg-1">
            {lines.map((l, i) => <Said key={i} text={l} onOpen={onOpen} hide={!all && i >= SHOWN} />)}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-start gap-2 pt-1">
          <p className="min-h-5 text-small leading-5 text-fg-3">{past ? 'Nothing was written for this day.' : 'It writes itself at 07:00 on weekdays.'}</p>
          {!past && <Button variant="quiet" onClick={onWrite} disabled={empty} tip={empty ? 'Nothing to write about yet' : 'Word the facts as they are now: a small model call, a cent or less'}>Write it now</Button>}
        </div>
      )}
      </div>
      <div className="flex h-8 items-center @7xl:hidden">
        {w && !writing && !reading && lines.length > SHOWN && <Button variant="ghost" size="sm" onClick={() => setAll(!all)} className="-ml-2">{all ? 'Show less' : 'Show all'}</Button>}
      </div>
    </section>
  )
}

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** The month: pick the day whose standup to read. A dot is how much happened that day; weekends are quiet, days to come are off. */
export function DayPicker({ day, today, busy, onPick }: { day: string; today: string; busy: Record<string, number>; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(() => { const d = dayOf(day); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const first = (month.getDay() + 6) % 7 // weeks start on Monday
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))]
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const last = dayOf(today)
  return (
    <div className="px-3 py-2">
      <div className="flex h-8 items-center justify-between">
        <Button variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" onClick={() => shift(-1)} />
        <span className="text-small font-semibold text-fg-1">{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
        <Button variant="ghost" size="sm" icon={ChevronRight} label="Next month" onClick={() => shift(1)} disabled={month.getFullYear() * 12 + month.getMonth() >= last.getFullYear() * 12 + last.getMonth()} />
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className={`flex h-6 items-center justify-center text-micro font-semibold ${i > 4 ? 'text-fg-4' : 'text-fg-3'}`}>{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} />
          const k = key(d), n = busy[k] ?? 0, on = k === day, rest = d.getDay() % 6 === 0
          return (
            <Button key={k} variant="ghost" disabled={k > today} aria-pressed={on} label={`${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${n ? `, ${n} thing${n === 1 ? '' : 's'} done` : ''}`}
                    onClick={(e) => { hide(e.currentTarget.closest<HTMLElement>('[popover]')); onPick(k) }}
                    className={`mx-auto flex size-9 flex-col items-center justify-center rounded-ctl px-0 py-0 text-small tabular-nums disabled:cursor-default disabled:opacity-30 ${on ? 'bg-accent text-on-accent font-semibold' : k === today ? 'font-semibold text-accent-text hov' : rest ? 'text-fg-4 hov' : 'text-fg-2 hov'}`}>
              {d.getDate()}
              <span className={`mt-0.5 size-1 rounded-full ${n ? (on ? 'bg-on-accent' : 'bg-accent') : 'bg-transparent'}`} />
            </Button>
          )
        })}
      </div>
    </div>
  )
}

/** A card of one centred line and its quiet action: a day with nothing, or a read that failed. */
export function Notice({ role, children, action }: { role?: 'alert'; children: ReactNode; action: ReactNode }) {
  return (
    <div role={role} className="card flex min-h-40 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
      <p className="text-body text-fg-2">{children}</p>
      {action}
    </div>
  )
}
