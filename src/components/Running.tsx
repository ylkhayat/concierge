// Running: what works now, and where, as one grid. Down: the work (a PR, a ticket, a stack) with what it started
// under it (side quests, jobs, watches). Across: every worktree, by machine, shaded by how recently it was used. A lit
// cell is the worktree that line holds. Pointing at a run opens its terminal; clicking it lists its background work.
// The server's /running says it all.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Check,
  CircleCheck,
  CircleDashed,
  Clock,
  CornerDownRight,
  Eye,
  FolderGit2,
  Layers,
  LoaderCircle,
  CircleHelp,
  Search,
  Server,
  TerminalSquare,
  Zap,
} from 'lucide-react'
import type { Slot } from '../../server/pool.ts'
import type { BgTask } from '../../server/background.ts'
import { useApi } from '../query.ts'
import { ago } from '../time.ts'
import { api, designNow } from '../lib.ts'
import { Button } from '../design/Button.tsx'
import { Tip } from '../design/Tip.tsx'
import type { MenuItem } from '../design/Menu.tsx'
import { PageHead, PAGE, useRowKeys } from '../next/kit/PageHead.tsx'
import { StopBtn } from './Background.tsx'

type Watch = {
  id?: string
  check: string
  then: string
  until: string
  at?: string
  run?: string
  log?: string
  on?: string
  error?: string
}
type Run = {
  key: string
  kind: 'pr' | 'exec'
  id: string
  label: string
  state: string
  since?: string
  machine?: string
  tasks: number
  ended: number
  watches?: Watch[]
  parent?: string
  role?: string
  helpers?: number
}
type Held = Slot & { pr?: string; label?: string; run?: string }
type Row = Run & { group: Group }
type Group = (typeof GROUPS)[number]
type Toast = (m: string, tone?: 'ok' | 'error') => void
export type Task = BgTask & { alive: boolean; cpu: number; mb: number; tail?: string }
const GROUPS = ['Working', 'Side missions', 'Holding a worktree'] as const
const GROUP_ICON = { Working: Zap, 'Side missions': Layers, 'Holding a worktree': FolderGit2 }
const colName = (x: Held) => x.path.split('/').pop() ?? x.path
export const baseOf = (r: Pick<Run, 'kind' | 'id' | 'key'>) =>
  r.kind === 'pr' ? `/prs/${encodeURIComponent(r.id)}` : `/exec/${r.key.slice(5)}`
const MIN = 60_000
/** Whether the window is wide enough for the worktree grid beside the runs; narrower, the worktrees are listed below them. */
function useWide() {
  const [on, setOn] = useState(() => matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const m = matchMedia('(min-width: 1024px)'),
      f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return on
}

/** The new design asks the view's own width, not the window's: the grid needs about 1200px, below it the list layout. */
function useBoxWide(box: { current: HTMLElement | null }, on: boolean) {
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!on || !box.current) return
    const el = box.current,
      f = () => setW(el.clientWidth)
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [on, box])
  return w >= 1200
}

/** A worktree's heat: in use burns (and breathes, when it's this row's), a free one cools with the time since it was
 *  last used, one never used is cold. */
function heat(x: Held, held: boolean): string {
  // the new design: one accent, so the pool's shades are grey (how recently it was used), not a second blue
  if (designNow() === 'next') {
    if (x.busy) return held ? 'bg-fg-1 animate-[heat_2.4s_var(--ease-inout)_infinite]' : 'bg-fg-1'
    const age = x.since ? Date.now() - Date.parse(x.since) : Infinity
    return age < 10 * MIN ? 'bg-fg-2' : age < 60 * MIN ? 'bg-fg-3' : age < 24 * 60 * MIN ? 'bg-fg-4' : 'bg-fill-strong'
  }
  if (x.busy) return held ? 'bg-run animate-[heat_2.4s_var(--ease-inout)_infinite]' : 'bg-run/80'
  const idle = x.since ? Date.now() - Date.parse(x.since) : Infinity
  const shade =
    idle < 10 * MIN
      ? 'bg-run/65'
      : idle < 60 * MIN
        ? 'bg-run/45'
        : idle < 24 * 60 * MIN
          ? 'bg-run/30'
          : 'bg-fill-strong'
  return held ? `${shade} ring-1 ring-run/50` : shade
}

/**
 * A terminal on hover: the run's background work, the last lines each printed, read every few seconds while it's open.
 * It opens after a short pause (so passing over doesn't flash it) and stays while the pointer is on it.
 */
function Terminal({ r, only, children }: { r: Run; only?: Watch; children: ReactNode }) {
  // only: one job's output, large, not the run's whole background
  const id = 'term' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const pop = useRef<HTMLDivElement>(null),
    timer = useRef<number>(undefined)
  const [open, setOpen] = useState(false)
  const [tasks, setTasks] = useState<Task[]>()
  const [jobs, setJobs] = useState<Record<string, string>>({}) // a job's log → its output so far (from whichever machine runs it)
  const runsJobs = only ? [only] : (r.watches ?? []).filter((w) => w.run && w.log)
  useEffect(() => {
    if (!open) return
    let on = true
    const get = () => {
      if (!only)
        void api(`${baseOf(r)}/background`).then(
          (v: { tasks: Task[] }) => on && setTasks(v.tasks),
          () => on && setTasks([]),
        )
      for (const w of runsJobs.filter((x) => x.log))
        void api(`/jobs/tail?log=${encodeURIComponent(w.log!)}${w.on ? `&on=${encodeURIComponent(w.on)}` : ''}`).then(
          (v: { tail: string }) => on && setJobs((j) => ({ ...j, [w.log!]: v.tail })),
          () => {},
        )
    }
    get()
    const t = setInterval(get, 3000)
    return () => {
      on = false
      clearInterval(t)
    }
  }, [open, r.key, only?.log]) // eslint-disable-line react-hooks/exhaustive-deps
  const show = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      try {
        pop.current?.showPopover()
      } catch {
        /* shown */
      }
      setOpen(true)
    }, 140)
  }
  const hide = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      try {
        pop.current?.hidePopover()
      } catch {
        /* gone */
      }
      setOpen(false)
    }, 180)
  }
  const list = (tasks ?? [])
    .filter((t) => !t.parent)
    .sort((a, b) => Number(b.alive) - Number(a.alive) || b.at.localeCompare(a.at))
    .slice(0, 3)
  return (
    <span
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={designNow() === 'next' ? undefined : show}
      onBlur={hide}
      style={{ anchorName: `--${id}` } as CSSProperties}
      className="flex min-w-0 flex-1"
    >
      {children}
      <div
        ref={pop}
        popover="manual"
        onMouseEnter={show}
        onMouseLeave={hide}
        style={
          {
            positionAnchor: `--${id}`,
            positionArea: 'bottom span-right',
            positionTryFallbacks: 'flip-block, flip-inline',
            inset: 'auto',
          } as CSSProperties
        }
        className={`m-0 mt-1.5 ${only ? 'w-[min(900px,90vw)]' : 'w-[min(620px,85vw)]'} overflow-hidden rounded-card border border-term-line bg-term-bg p-0 text-left shadow-e3 animate-[rise-in_200ms_var(--ease-out)]`}
      >
        <div className="flex items-center gap-2 border-b border-term-line px-3 py-1.5 font-mono text-micro text-term-dim">
          <span className="flex gap-1">
            <span className="size-2 rounded-full bg-term-err/70" />
            <span className="size-2 rounded-full bg-wait/70" />
            <span className="size-2 rounded-full bg-term-prompt/70" />
          </span>
          <span className="min-w-0 flex-1 truncate">
            {refOf(r).ref} · {refOf(r).title}
          </span>
          {r.machine && <span className="shrink-0">{r.machine}</span>}
        </div>
        <div className="max-h-[55vh] overflow-auto">
          {runsJobs.map((w) => (
            <TermBlock
              key={w.log ?? w.run}
              tall={!!only}
              cmd={w.run!}
              meta={`job${w.on ? ` on ${w.on}` : ''} · since ${ago(w.at ?? w.until)}`}
              live
              text={
                w.error
                  ? `couldn't start: ${w.error}`
                  : w.log
                    ? jobs[w.log]
                    : "its output isn't written anywhere Concierge can read"
              }
            />
          ))}
          {only ? null : tasks === undefined && !runsJobs.length ? (
            <p className="px-3 py-4 font-mono text-micro text-term-dim">reading…</p>
          ) : !list.length && !runsJobs.length ? (
            <p className="px-3 py-4 font-mono text-micro text-term-dim">
              nothing in the background: no terminal to show
            </p>
          ) : (
            list.map((t) => (
              <TermBlock
                key={t.id}
                cmd={t.cmd}
                live={t.alive}
                meta={t.alive ? `${t.cpu}% · ${t.mb} MB` : t.endedAt ? `ended ${ago(t.endedAt)}` : 'ended'}
                text={t.tail ?? (t.kind === 'agent' ? (t.summary ?? 'a helper: its words are on its run') : undefined)}
              />
            ))
          )}
        </div>
      </div>
    </span>
  )
}
/** A job's line: pointing at it opens its output, large; a watch has none to show. */
const JobLine = ({ r, w, children }: { r: Run; w: Watch; children: ReactNode }) => {
  const row = <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
  return w.run ? (
    <Terminal r={r} only={w}>
      {row}
    </Terminal>
  ) : (
    row
  )
}
/** One command in the terminal: its prompt line, then the last lines it printed, scrolled to the end. */
export function TermBlock({
  cmd,
  meta,
  live,
  text,
  tall,
  preClass,
}: {
  cmd: string
  meta: string
  live: boolean
  text?: string
  tall?: boolean
  preClass?: string
}) {
  const ref = useRef<HTMLPreElement>(null)
  // eslint-disable-next-line no-control-regex
  const lines = (text ?? '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .trimEnd()
    .split('\n')
    .slice(tall ? -200 : -18)
    .join('\n')
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight })
  }, [lines])
  return (
    <div className="border-b border-term-line px-3 py-2 font-mono text-micro last:border-0">
      <p className="flex items-center gap-2">
        <span className="text-term-prompt">$</span>
        <code className="min-w-0 flex-1 truncate text-term-cmd" title={cmd}>
          {cmd}
        </code>
        <span className={`shrink-0 tabular-nums ${live ? 'text-term-prompt' : 'text-term-dim'}`}>
          {live && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-term-prompt" />}
          {meta}
        </span>
      </p>
      <pre
        ref={ref}
        className={`mt-1 overflow-auto leading-relaxed whitespace-pre-wrap break-all text-term-fg ${preClass ?? (tall ? 'h-[min(28rem,50vh)]' : 'max-h-48')}`}
      >
        {text === undefined ? (
          <span className="text-term-dim">reading…</span>
        ) : (
          lines || <span className="text-term-dim">nothing printed yet</span>
        )}
      </pre>
    </div>
  )
}

/** A run's reference and title: #6001 and its title; a ticket run's ids; a stack pass. */
function refOf(r: Run): { ref: string; title: string } {
  if (r.kind === 'pr') {
    const n = r.id.split('#')[1] ?? r.id
    return { ref: `#${n}`, title: r.label.replace(new RegExp(`^#${n}\\s*`), '') || r.label }
  }
  const m = /^((?:[A-Z][A-Z0-9]*-\d+)(?:,\s*[A-Z][A-Z0-9]*-\d+)*)(?::\s*|$)([\s\S]*)$/.exec(r.label)
  if (m) return { ref: m[1].replace(/\s+/g, ' '), title: m[2].replace(/^Go ahead with:\s*-?\s*/i, '') || 'Ship run' }
  const st = /^Stack pass:\s*(.*)$/.exec(r.label)
  return st ? { ref: 'stack', title: st[1] } : { ref: /^[A-Z][A-Z0-9]*-\d+$/.test(r.id) ? r.id : 'run', title: r.label }
}

/** A run's background work as a grid of terminals, side by side and wrapping: each its command and its last lines,
 *  read every 2s while the panel is open; a running one can be stopped (armed). */
function Missions({ r, toast }: { r: Run; toast: Toast }) {
  const [tasks, setTasks] = useState<Task[]>()
  useEffect(() => {
    let on = true
    const get = () =>
      api(`${baseOf(r)}/background`).then(
        (v: { tasks: Task[] }) => on && setTasks(v.tasks),
        () => on && setTasks([]),
      )
    void get()
    const t = setInterval(get, 2000)
    return () => {
      on = false
      clearInterval(t)
    }
  }, [r.key])
  const list = (tasks ?? [])
    .filter((t) => !t.parent)
    .sort((a, b) => Number(b.alive) - Number(a.alive) || b.at.localeCompare(a.at))
  if (!tasks) return <p className="font-mono text-micro text-fg-3">reading…</p>
  if (!list.length) return <p className="text-meta text-fg-3">Nothing in the background.</p>
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(26rem,100%),1fr))] gap-2">
      {list.map((t) => (
        <div
          key={t.id}
          className="flex min-w-0 flex-col overflow-hidden rounded-ctl border border-term-line bg-term-bg"
        >
          <TermBlock
            cmd={t.cmd}
            live={t.alive}
            meta={
              t.alive
                ? `${t.cpu}% · ${t.mb} MB`
                : t.stoppedAt
                  ? `stopped ${ago(t.stoppedAt)}`
                  : t.endedAt
                    ? `ended ${ago(t.endedAt)}`
                    : 'ended'
            }
            text={
              t.tail ??
              (t.kind === 'agent'
                ? (t.summary ?? 'a helper: its words are on its run')
                : t.output
                  ? ''
                  : "its output isn't written anywhere Concierge can read")
            }
            tall
          />
          {t.alive && (
            <StopBtn
              base={baseOf(r)}
              body={{ task: t.id }}
              what="it"
              toast={toast}
              k={t.id}
              label="Stop"
              labelArmed="confirm stop"
              className="btn-ghost btn-sm m-1.5 mt-0 self-end font-mono text-micro text-term-dim hover:text-term-err"
            >
              stop
            </StopBtn>
          )}
        </div>
      ))}
    </div>
  )
}

/** A run's status as GitHub shows one: its icon and tone, and what it is doing in a few words. */
function statusOf(r: Run): { icon: typeof Zap; tone: string; spin?: boolean; label: string; detail: string } {
  const job = r.watches?.find((w) => w.run),
    watch = r.watches?.[0]
  if (r.state === 'running')
    return { icon: LoaderCircle, tone: 'text-run-text', spin: true, label: 'working', detail: 'the agent is working' }
  if (r.state === 'queued') return { icon: Clock, tone: 'text-wait-text', label: 'queued', detail: 'queued' }
  if (job)
    return {
      icon: TerminalSquare,
      tone: job.error ? 'text-fail-text' : 'text-run-text animate-pulse',
      label: 'job',
      detail: `${job.error ? 'failed: ' : ''}${job.run}`,
    }
  if (watch) return { icon: Eye, tone: 'text-run-text', label: 'watching', detail: `watching: ${watch.then}` }
  if (r.tasks)
    return {
      icon: LoaderCircle,
      tone: 'text-ok-text',
      spin: true,
      label: 'background',
      detail: `${r.tasks} running in the background`,
    }
  if (r.ended) return { icon: CircleCheck, tone: 'text-fg-3', label: 'ended', detail: `${r.ended} ended` }
  return { icon: CircleDashed, tone: 'text-fg-4', label: 'idle', detail: 'holds a worktree' }
}

/** One number up top: a small tile with its icon, tinted while it isn't zero. */
const Stat = ({ icon: I, n, of, label }: { icon: typeof Zap; n: number; of?: number; label: string }) => (
  <span className="flex min-w-36 items-center gap-2.5 rounded-ctl bg-surface-1 px-3 py-2 shadow-e1">
    <span
      className={`flex size-7 items-center justify-center rounded-ctl transition-colors duration-300 ${n ? 'bg-run/15 text-run-text' : 'bg-fill text-fg-3'}`}
    >
      <I className="size-3.5" />
    </span>
    <span className="min-w-0">
      <span className="block text-reading font-semibold tabular-nums leading-tight text-fg-1">
        {n}
        {of !== undefined && <span className="text-meta font-normal text-fg-4"> of {of}</span>}
      </span>
      <span className="block text-micro text-fg-3">{label}</span>
    </span>
  </span>
)

// the order rows were first seen in, for the life of the page (see `shown`)
const firstSeen = new Map<string, number>()
const seenAt = (key: string) => {
  if (!firstSeen.has(key)) firstSeen.set(key, firstSeen.size)
  return firstSeen.get(key)!
}

export function Running({
  onOpenPr,
  onOpenTicket,
  toast,
}: {
  onOpenPr: (id: string) => void
  onOpenTicket: (id: string) => void
  toast: Toast
}) {
  const q = useApi<{
      runs: Run[]
      slots: Held[]
      jobs?: { on: string; hosts: { name: string; up: boolean; here: boolean }[] }
    }>('/running', { refetchInterval: 10_000 }),
    d = q.data
  const jobsOn = (h: { name: string; here: boolean }) =>
    api('/settings', { jobMachine: h.here ? '' : h.name }).then(
      () => {
        toast(`Jobs run on ${h.name} from now on`)
        void q.refetch()
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const nx = designNow() === 'next'
  const box = useRef<HTMLElement>(null)
  const wideWin = useWide(),
    wideBox = useBoxWide(box, nx)
  useRowKeys(box, undefined, nx)
  const wide = nx ? wideBox : wideWin

  const [picked, setPicked] = useState<string>()
  // the new design: a grid wider than its box scrolls inside it, with a fade on the edge that still has more
  const scroller = useRef<HTMLDivElement>(null)
  const [fadeEdge, setMore] = useState(false)
  // a cell that stays while the grid scrolls sideways is painted over what passes under it; otherwise it is the page's own
  const sur = nx ? (wide && fadeEdge ? 'bg-bg-app' : '') : 'bg-surface-1'
  useEffect(() => {
    const el = scroller.current
    if (!nx || !el) return
    const f = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    el.addEventListener('scroll', f, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', f)
    }
  }, [nx, wide, d])
  const [find, setFind] = useState('')
  const [chosen, setShow] = useState<'active' | 'all'>()
  const [hov, setHov] = useState<{ r?: string; c?: number }>({}) // the cell under the pointer: its column lights up
  // the page's first draw rises in, row by row; a refresh after that draws nothing new
  const [entered, setEntered] = useState(false)
  useEffect(() => {
    if (d && !entered) {
      const t = setTimeout(() => setEntered(true), 900)
      return () => clearTimeout(t)
    }
  }, [d, entered])
  const runs = d?.runs ?? []
  // columns: machine, then repository, then slot; the pool's first, an agent's own worktrees after
  const slots = [...(d?.slots ?? [])].sort(
    (a, b) =>
      a.machine.localeCompare(b.machine) ||
      Number(!!a.adhoc) - Number(!!b.adhoc) ||
      a.repo.localeCompare(b.repo) ||
      a.slot - b.slot ||
      a.path.localeCompare(b.path),
  )
  const machines = [...new Set(slots.map((x) => x.machine))]
  // rows: the runs, and the PRs a worktree sits on with no run; each group in a fixed order (by key), so a refresh never reorders
  const rows: Row[] = runs.map((r) => ({
    ...r,
    group: r.state !== 'done' ? ('Working' as const) : ('Side missions' as const),
  }))
  for (const x of slots)
    if (x.pr && !rows.some((r) => r.kind === 'pr' && r.id === x.pr))
      rows.push({
        key: x.pr,
        kind: 'pr',
        id: x.pr,
        label: x.label ?? x.pr,
        state: 'done',
        tasks: 0,
        ended: 0,
        group: 'Holding a worktree',
      })
  rows.sort((a, b) => a.key.localeCompare(b.key))
  const open = (r: Run) => (r.kind === 'pr' ? onOpenPr(r.id) : onOpenTicket(r.id))
  // active: an agent at work, a job or watch under way, or background work still running
  const active = (r: Row) => r.state === 'running' || r.state === 'queued' || r.tasks > 0 || !!r.watches?.length
  const show = chosen ?? 'all' // everything, the active first: the page is the whole picture
  const words = find.trim().toLowerCase().replace(/^#/, '')
  // Within the active ones and within the rest, a row keeps the place it first took (newest on top). They were
  // ordered by `since`, which moves every time a run starts again or its side work changes, so rows swapped places on
  // a refresh while you were reaching for one. What is seen for the first time together is placed oldest first
  for (const r of [...rows].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? '') || b.key.localeCompare(a.key)))
    seenAt(r.key)
  const shown = rows
    .filter(
      (r) =>
        (show === 'all' || active(r)) && (!words || `${refOf(r).ref} ${r.id} ${r.label}`.toLowerCase().includes(words)),
    )
    .sort((a, b) => Number(active(b)) - Number(active(a)) || seenAt(b.key) - seenAt(a.key))
  const sel = rows.find((r) => r.key === picked)
  // worktrees are numbered per machine (1, 2, …); the name is the tooltip's
  const num = slots.map((x, i) => slots.slice(0, i + 1).filter((y) => y.machine === x.machine).length)
  const holds = (r: Row, x: Held) => (x.run ? x.run === r.key : r.kind === 'pr' && x.pr === r.id)
  const first = (c: number) => c === 0 || slots[c - 1].machine !== slots[c].machine
  const tip = (x: Held, c: number) =>
    `${x.machine} · worktree ${num[c]} · ${colName(x)}${x.ref ? ` · ${x.ref}` : ''}${x.adhoc ? ' · made by an agent' : ''}${x.busy ? ' · in use' : x.since ? ` · idle ${ago(x.since)}` : ''}${x.label ? `\n${x.label}` : ''}`
  // the lines: each piece of work, then what it started, under it: its jobs and watches, then its side quests (and theirs)
  type Line = { key: string; r: Row; depth: number; w?: Watch }
  const lines: Line[] = []
  const under = (r: Row, depth: number) => {
    lines.push({ key: r.key, r, depth })
    for (const w of r.watches ?? []) lines.push({ key: `${r.key}:${w.id ?? w.at ?? w.check}`, r, depth: depth + 1, w })
    for (const k of shown.filter((x) => x.parent === r.key)) under(k, depth + 1)
  }
  for (const r of shown.filter((x) => !x.parent || !shown.some((y) => y.key === x.parent))) under(r, 0)
  // a job's own worktree is its line's (its lease is side-<watch>), not its parent's
  const cell = (l: Line, x: Held) =>
    l.w
      ? !!l.w.id && x.who === `side-${l.w.id}`
      : holds(l.r, x) && !(x.who?.startsWith('side-') && l.r.watches?.some((w) => x.who === `side-${w.id}`))
  const loose = slots.map((x, c) => (x.busy && !lines.some((l) => cell(l, x)) ? c : -1)).filter((c) => c >= 0)
  const rise = (i: number): CSSProperties | undefined =>
    entered ? undefined : { animation: `rise-in 420ms var(--ease-out) ${Math.min(i, 16) * 28}ms both` }
  let at = machines.length
  const working = rows.filter((r) => r.group === 'Working').length,
    bg = runs.reduce((n, r) => n + r.tasks, 0),
    inUse = slots.filter((x) => x.busy).length
  // the new design's menu: where jobs run (it was a row of buttons in the page's head)
  const more: MenuItem[] =
    d?.jobs && d.jobs.hosts.length > 1
      ? [
          { heading: 'Run jobs on' },
          ...d.jobs.hosts.map((h) => ({
            id: `jobs:${h.name}`,
            label: h.name,
            icon: d.jobs!.on === h.name ? Check : undefined,
            disabled: !h.up && d.jobs!.on !== h.name,
            hint: h.up ? undefined : 'Does not answer',
            onSelect: () => {
              if (d.jobs!.on !== h.name) void jobsOn(h)
            },
          })),
        ]
      : []
  const facts = !d
    ? '\u00a0'
    : [
        `${working} at work`,
        bg ? `${bg} in the background` : '',
        slots.length ? `${inUse} of ${slots.length} worktrees in use` : '',
      ]
        .filter(Boolean)
        .join(' · ')
  return (
    <main
      ref={box}
      className={
        nx
          ? `flex min-h-0 min-w-0 flex-1 flex-col ${wide ? '' : 'overflow-y-auto'}`
          : `flex min-h-0 min-w-0 flex-1 flex-col gap-4 px-4 pb-4 pt-6 md:px-8 ${wide ? '' : 'overflow-y-auto'}`
      }
    >
      {nx && (
        <div className={PAGE}>
          <PageHead
            name="Agents"
            sub={facts}
            more={more}
            moreLabel="Where jobs run"
            help={{
              what: (
                <>
                  Who is working now, and where: each run with the worktree it holds. A worktree's shade is how recently
                  it was used
                  <span className="mt-1 flex items-center gap-1.5">
                    cold
                    <span className="size-2.5 rounded-xs bg-fill-strong" />
                    <span className="size-2.5 rounded-xs bg-fg-4" />
                    <span className="size-2.5 rounded-xs bg-fg-3" />
                    <span className="size-2.5 rounded-xs bg-fg-2" />
                    <span className="size-2.5 rounded-xs bg-fg-1" />
                    in use
                  </span>
                </>
              ),
              keys: [
                ['j / k', 'walk the runs'],
                ['↵', 'open the PR or ticket'],
                ['/', 'filter'],
                ['point', 'at a run for its terminal'],
              ],
            }}
          />
        </div>
      )}
      <div className={nx ? `${PAGE} flex min-h-0 flex-1 flex-col gap-3 px-5 pb-4` : 'contents'}>
        {!nx && (
          <header className="shrink-0 space-y-3">
            <h1 className="text-title font-semibold text-fg-1">Running</h1>
            <div className="flex flex-wrap gap-2">
              <Stat icon={Zap} n={rows.filter((r) => r.group === 'Working').length} label="at work" />
              <Stat icon={Layers} n={runs.reduce((n, r) => n + r.tasks, 0)} label="side missions running" />
              <Stat icon={Eye} n={runs.reduce((n, r) => n + (r.watches?.length ?? 0), 0)} label="watching" />
              <Stat
                icon={FolderGit2}
                n={slots.filter((x) => x.busy).length}
                of={slots.length}
                label="worktrees in use"
              />
              {/* where jobs (evals, long suites agents hand over) run: the machine on your VPN */}
              {d?.jobs && d.jobs.hosts.length > 1 && (
                <span className="flex items-center gap-2 rounded-ctl bg-surface-1 px-3 py-2 shadow-e1">
                  <span className="text-micro text-fg-3">
                    Jobs run on<span className="block text-fg-4">the one on your VPN</span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {d.jobs.hosts.map((h) => {
                      const on = d.jobs!.on === h.name
                      return (
                        <button
                          key={h.name}
                          onClick={() => !on && jobsOn(h)}
                          disabled={!h.up && !on}
                          aria-pressed={on}
                          title={
                            h.up ? (on ? `Jobs run on ${h.name}` : `Run jobs on ${h.name}`) : `${h.name} doesn't answer`
                          }
                          className={`btn-ghost btn-sm inline-flex items-center gap-1.5 transition-colors duration-200 ${on ? 'bg-run/15 font-semibold text-run-text' : ''}`}
                        >
                          <span className={`size-1.5 rounded-full ${h.up ? 'bg-ok' : 'bg-fg-4'}`} />
                          {h.name}
                        </button>
                      )
                    })}
                  </span>
                </span>
              )}
            </div>
          </header>
        )}

        {/* the grid: down, the work (a PR, a ticket, a stack) with what it started under it (side quests, jobs, watches);
          across, every worktree by machine. A lit cell is the worktree that line holds, so who works where reads at once */}
        <section
          className={`flex min-h-0 flex-col overflow-hidden ${nx ? 'border-t border-line' : 'card'} ${wide ? 'flex-1' : 'shrink-0'}`}
        >
          <div className={`flex shrink-0 items-center gap-2 border-b border-line py-2 ${nx ? 'pr-1' : 'px-3'}`}>
            <span className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-4" />
              <input
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Filter by PR or ticket: #6001, AI-1114, eval…"
                aria-label="Filter runs by PR or ticket"
                data-filter
                className="w-full rounded-ctl bg-fill py-1 pl-8 pr-2.5 text-small text-fg-1 outline-none placeholder:text-fg-4 focus:ring-1 focus:ring-accent/60"
              />
            </span>
            <span className="flex gap-0.5">
              {(['active', 'all'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setShow(f)}
                  aria-pressed={show === f}
                  className={`btn-ghost btn-sm ${show === f ? 'bg-fill font-semibold text-fg-1' : 'text-fg-3'}`}
                >
                  {f === 'active' ? `Active ${rows.filter(active).length}` : `All ${rows.length}`}
                </button>
              ))}
            </span>
          </div>
          <div
            ref={scroller}
            style={
              nx && fadeEdge
                ? { maskImage: 'linear-gradient(to right, #000 calc(100% - 2.5rem), transparent)' }
                : undefined
            }
            className="min-h-0 flex-1 overflow-auto"
          >
            <div
              className={`grid items-center ${wide ? (nx ? 'w-full' : 'min-w-max') : ''}`}
              style={{
                ...(nx && wide ? { minWidth: `calc(22rem + ${slots.length * 8}rem + 7rem)` } : undefined),
                gridTemplateColumns: wide
                  ? nx
                    ? `minmax(22rem,4fr) repeat(${slots.length}, minmax(8rem,1fr)) 7rem`
                    : `minmax(22rem,30rem) repeat(${slots.length}, 7.5rem) 7rem`
                  : 'minmax(0,1fr) 7rem',
              }}
            >
              {/* the axis: machines, then their worktrees by number, each shaded by how recently it was used */}
              {wide &&
                (nx ? (
                  <div className="sticky top-0 z-20 col-span-full grid grid-cols-subgrid bg-bg-app">
                    <div
                      className={`sticky left-0 top-0 z-20 row-span-2 self-stretch whitespace-nowrap ${sur} px-3 py-2 ${nx ? 'text-meta text-fg-3' : 'text-micro text-fg-4'}`}
                    >
                      {slots.length > 0 && (
                        <>
                          work, and what it started<span className="block">→ the worktree each holds</span>
                        </>
                      )}
                    </div>
                    {machines.map((m) => {
                      const n = slots.filter((x) => x.machine === m),
                        b = n.filter((x) => x.busy).length
                      return (
                        <div
                          key={m}
                          style={{ gridColumn: `span ${n.length}` }}
                          className={`sticky top-0 z-10 flex items-center gap-1 overflow-hidden border-l border-line ${sur} px-1.5 pt-2 text-micro`}
                        >
                          <Server className="size-3 shrink-0 text-fg-3" />
                          <span className="truncate font-medium text-fg-1">{m}</span>
                          <span className="ml-auto shrink-0 tabular-nums text-fg-3">
                            {b} of {n.length} in use
                          </span>
                        </div>
                      )
                    })}
                    <div className={`sticky top-0 z-10 row-span-2 self-stretch ${sur}`} />
                    {slots.map((x, c) => (
                      <div
                        key={x.path}
                        onMouseEnter={() => setHov({ c })}
                        onMouseLeave={() => setHov({})}
                        title={tip(x, c)}
                        className={`sticky top-7 z-10 flex flex-col items-start gap-0.5 self-stretch ${sur} pb-2 pt-1 ${first(c) ? 'border-l border-line' : ''} ${hov.c === c ? '!bg-hover' : ''}`}
                      >
                        {/* what the worktree is: its name, whose repo, what it is on, and whether it is in use */}
                        <span className="flex w-full items-center gap-1.5 px-1.5">
                          <span
                            className={`block size-2.5 shrink-0 rounded-xs transition-colors duration-200 ${heat(x, false)}`}
                          />
                          <span className="min-w-0 truncate font-mono text-micro font-medium text-fg-1">
                            {x.adhoc ? colName(x) : `pool ${x.slot}`}
                          </span>
                        </span>
                        <span className="w-full truncate px-1.5 text-micro text-fg-3">
                          {x.repo.split('/').pop()}
                          {x.adhoc ? ' · agent-made' : ''}
                        </span>
                        <span className="w-full truncate px-1.5 font-mono text-micro text-fg-4">
                          {x.label?.split(' ')[0] ?? x.ref?.replace(/^origin\//, '') ?? x.head?.slice(0, 8) ?? ''}
                        </span>
                        <span
                          className={`w-full truncate px-1.5 text-micro ${x.busy ? (nx ? 'font-medium text-fg-1' : 'font-medium text-run-text') : 'text-fg-4'}`}
                        >
                          {x.busy ? 'in use' : x.since ? `idle ${ago(x.since)}` : 'never used'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <div
                      className={`sticky left-0 top-0 z-20 row-span-2 self-stretch whitespace-nowrap ${sur} px-3 py-2 ${nx ? 'text-meta text-fg-3' : 'text-micro text-fg-4'}`}
                    >
                      {slots.length > 0 && (
                        <>
                          work, and what it started<span className="block">→ the worktree each holds</span>
                        </>
                      )}
                    </div>
                    {machines.map((m) => {
                      const n = slots.filter((x) => x.machine === m),
                        b = n.filter((x) => x.busy).length
                      return (
                        <div
                          key={m}
                          style={{ gridColumn: `span ${n.length}` }}
                          className={`sticky top-0 z-10 flex items-center gap-1 overflow-hidden border-l border-line ${sur} px-1.5 pt-2 text-micro`}
                        >
                          <Server className="size-3 shrink-0 text-fg-3" />
                          <span className="truncate font-medium text-fg-1">{m}</span>
                          <span className="ml-auto shrink-0 tabular-nums text-fg-3">
                            {b} of {n.length} in use
                          </span>
                        </div>
                      )
                    })}
                    <div className={`sticky top-0 z-10 row-span-2 self-stretch ${sur}`} />
                    {slots.map((x, c) => (
                      <div
                        key={x.path}
                        onMouseEnter={() => setHov({ c })}
                        onMouseLeave={() => setHov({})}
                        title={tip(x, c)}
                        className={`sticky top-7 z-10 flex flex-col items-start gap-0.5 self-stretch ${sur} pb-2 pt-1 ${first(c) ? 'border-l border-line' : ''} ${hov.c === c ? '!bg-hover' : ''}`}
                      >
                        {/* what the worktree is: its name, whose repo, what it is on, and whether it is in use */}
                        <span className="flex w-full items-center gap-1.5 px-1.5">
                          <span
                            className={`block size-2.5 shrink-0 rounded-xs transition-colors duration-200 ${heat(x, false)}`}
                          />
                          <span className="min-w-0 truncate font-mono text-micro font-medium text-fg-1">
                            {x.adhoc ? colName(x) : `pool ${x.slot}`}
                          </span>
                        </span>
                        <span className="w-full truncate px-1.5 text-micro text-fg-3">
                          {x.repo.split('/').pop()}
                          {x.adhoc ? ' · agent-made' : ''}
                        </span>
                        <span className="w-full truncate px-1.5 font-mono text-micro text-fg-4">
                          {x.label?.split(' ')[0] ?? x.ref?.replace(/^origin\//, '') ?? x.head?.slice(0, 8) ?? ''}
                        </span>
                        <span
                          className={`w-full truncate px-1.5 text-micro ${x.busy ? (nx ? 'font-medium text-fg-1' : 'font-medium text-run-text') : 'text-fg-4'}`}
                        >
                          {x.busy ? 'in use' : x.since ? `idle ${ago(x.since)}` : 'never used'}
                        </span>
                      </div>
                    ))}
                  </>
                ))}
              {!lines.length && (
                <p className="col-span-full px-4 py-10 text-center text-meta text-fg-3">
                  {find.trim()
                    ? `Nothing matches “${find.trim()}”.`
                    : show === 'active'
                      ? 'Nothing is running now.'
                      : 'Nothing is running, and no worktree is held.'}
                </p>
              )}
              {lines.map((l, n) => {
                const r = l.r,
                  { ref, title } = refOf(r),
                  st = statusOf(r),
                  w = l.w
                return (
                  <div
                    key={l.key}
                    style={rise(n)}
                    className={`group col-span-full grid grid-cols-subgrid items-center border-t border-line ${picked === r.key && !w ? 'bg-accent/8' : ''}`}
                  >
                    <div
                      className={`sticky left-0 z-[5] flex min-w-0 items-center gap-2 ${sur} py-1.5 pr-2`}
                      style={{ paddingLeft: `${0.75 + l.depth * 1.25}rem` }}
                    >
                      {l.depth > 0 && <CornerDownRight className="size-3 shrink-0 text-fg-4" />}
                      {w ? (
                        <JobLine r={r} w={w}>
                          {w.run ? (
                            <TerminalSquare
                              className={`size-3.5 shrink-0 ${w.error ? 'text-fail-text' : 'text-run-text'}`}
                            />
                          ) : (
                            <Eye className="size-3.5 shrink-0 text-run-text" />
                          )}
                          <span className="label shrink-0 text-fg-3">{w.run ? 'job' : 'watch'}</span>
                          <span
                            className="min-w-0 flex-1 truncate font-mono text-micro text-fg-2"
                            title={w.run ?? `${w.check}\nthen: ${w.then}`}
                          >
                            {w.error ? `failed: ${w.error}` : (w.run ?? w.then)}
                          </span>
                          {w.on && <span className="shrink-0 text-micro text-fg-4">{w.on}</span>}
                        </JobLine>
                      ) : (
                        <Terminal r={r}>
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <st.icon
                              className={`size-3.5 shrink-0 ${st.tone} ${st.spin ? 'animate-spin' : ''}`}
                              aria-label={st.label}
                            />
                            {r.role === 'side' && <span className="label shrink-0 text-fg-3">side quest</span>}
                            <button
                              data-nav
                              onClick={() => open(r)}
                              title={`Open ${ref}`}
                              className="btn-ghost btn-sm shrink-0 !px-1 !py-0 font-mono text-meta font-semibold text-accent-text"
                            >
                              {ref}
                            </button>
                            <button
                              onClick={() => setPicked(picked === r.key ? undefined : r.key)}
                              title={`${r.label}\n${st.detail}`}
                              className="btn-ghost btn-sm min-w-0 flex-1 justify-start truncate !px-1 !py-0 text-left text-small font-normal text-fg-1"
                            >
                              {title}
                            </button>
                            {!!r.helpers && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 text-micro ${nx ? 'bg-fill text-fg-2' : 'bg-run/15 text-run-text'}`}
                                title="Agents it fanned out, still at work"
                              >
                                +{r.helpers} helper{r.helpers > 1 ? 's' : ''}
                              </span>
                            )}
                            {r.tasks - (r.helpers ?? 0) > 0 && (
                              <span
                                className="shrink-0 rounded-full bg-fill px-1.5 text-micro text-fg-3"
                                title="Commands it left running in the background"
                              >
                                {r.tasks - (r.helpers ?? 0)} bg
                              </span>
                            )}
                            {r.machine && (
                              <span className="hidden shrink-0 text-micro text-fg-4 lg:block">{r.machine}</span>
                            )}
                          </span>
                        </Terminal>
                      )}
                    </div>
                    {wide &&
                      slots.map((x, c) => {
                        const on = cell(l, x)
                        return (
                          <div
                            key={x.path}
                            onMouseEnter={() => setHov({ c })}
                            onMouseLeave={() => setHov({})}
                            title={on ? `${tip(x, c)}\nheld by ${w ? 'this job' : ref}` : undefined}
                            className={`flex h-full items-center justify-center ${first(c) ? 'border-l border-line' : ''} ${hov.c === c ? 'bg-hover' : ''}`}
                          >
                            {on ? (
                              <span
                                className={`mx-1.5 flex h-5 w-full items-center justify-center gap-1 rounded-chip text-micro font-medium ${nx ? (w || r.state === 'running' ? 'bg-accent-soft text-accent-text' : x.busy ? 'bg-fill-strong text-fg-1' : 'bg-fill text-fg-3') : x.busy || r.state === 'running' ? 'bg-run/20 text-run-text' : 'bg-fill text-fg-3'}`}
                              >
                                {(x.busy || r.state === 'running') && (
                                  <span
                                    className={`size-1.5 rounded-full ${nx ? (w || r.state === 'running' ? 'animate-pulse bg-accent' : 'bg-fg-2') : 'animate-pulse bg-run'}`}
                                  />
                                )}
                                {w
                                  ? 'job runs here'
                                  : r.state === 'running'
                                    ? 'agent here'
                                    : x.busy
                                      ? 'in use'
                                      : 'holds it'}
                              </span>
                            ) : (
                              <span className="block size-0.5 rounded-full bg-fill-strong" />
                            )}
                          </div>
                        )
                      })}
                    <span className="pr-3 text-right text-micro tabular-nums text-fg-4">
                      {w ? ago(w.at ?? w.until) : r.since ? ago(r.since) : ''}
                    </span>
                  </div>
                )
              })}
              {nx && lines.length > 0 && (
                <p className="col-span-full border-t border-line px-3 py-3 text-meta text-fg-4">
                  Nothing else is running
                </p>
              )}
              {/* in use, and no line above holds it: said, so no worktree is ever busy without a name */}
              {wide && loose.length > 0 && (
                <div className="col-span-full grid grid-cols-subgrid items-center border-t border-line">
                  <div
                    className={`sticky left-0 z-[5] flex items-center gap-2 ${sur} py-1.5 pl-3 pr-2 text-small text-fg-3`}
                  >
                    <CircleDashed className="size-3.5 text-fg-4" />
                    In use, by nothing listed here
                  </div>
                  {slots.map((x, c) => (
                    <div
                      key={x.path}
                      title={loose.includes(c) ? `${tip(x, c)}${x.who ? `\nheld by ${x.who}` : ''}` : undefined}
                      className={`flex h-full items-center justify-center ${first(c) ? 'border-l border-line' : ''}`}
                    >
                      {loose.includes(c) ? (
                        <span className="mx-1.5 flex h-5 w-full items-center justify-center truncate rounded-chip bg-wait/15 px-1 text-micro text-wait-text">
                          {x.who ?? 'in use'}
                        </span>
                      ) : (
                        <span className="block size-0.5 rounded-full bg-fill-strong" />
                      )}
                    </div>
                  ))}
                  <span />
                </div>
              )}
            </div>
          </div>
        </section>

        {!wide && machines.length > 0 && (
          <section className={`shrink-0 divide-y divide-line ${nx ? 'order-first border-t border-line' : 'card'}`}>
            {machines.map((m) => {
              const n = slots.filter((x) => x.machine === m)
              return (
                <div key={m} className="px-3 py-2">
                  <p className="flex items-center gap-1.5 text-micro">
                    <Server className="size-3 shrink-0 text-fg-3" />
                    <span className="font-medium text-fg-1">{m}</span>
                    <span className="tabular-nums text-fg-3">
                      {n.filter((x) => x.busy).length} of {n.length} in use
                    </span>
                  </p>
                  <ul className="mt-1.5 grid gap-1">
                    {n.map((x) => (
                      <li key={x.path} className="flex items-center gap-2 text-micro">
                        <span className={`block size-2.5 shrink-0 rounded-xs ${heat(x, false)}`} />
                        <span className="w-16 shrink-0 truncate font-mono font-medium text-fg-1">
                          {x.adhoc ? colName(x) : `pool ${x.slot}`}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-fg-3">
                          {x.repo.split('/').pop()}
                          {x.adhoc ? ' · agent-made' : ''}
                          {(x.label?.split(' ')[0] ?? x.ref?.replace(/^origin\//, ''))
                            ? ` · ${x.label?.split(' ')[0] ?? x.ref?.replace(/^origin\//, '')}`
                            : ''}
                        </span>
                        <span
                          className={`shrink-0 ${x.busy ? (nx ? 'font-medium text-fg-1' : 'font-medium text-run-text') : 'text-fg-4'}`}
                        >
                          {x.busy ? 'in use' : x.since ? `idle ${ago(x.since)}` : 'never used'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </section>
        )}
        {!nx && slots.length > 0 && (
          <p className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-micro text-fg-4">
            <span className="flex items-center gap-1.5">
              cold
              <span className="size-2.5 rounded-xs bg-fill-strong" />
              <span className="size-2.5 rounded-xs bg-run/30" />
              <span className="size-2.5 rounded-xs bg-run/45" />
              <span className="size-2.5 rounded-xs bg-run/65" />
              <span className="size-2.5 rounded-xs bg-run" />
              in use
            </span>
            <span className="ml-2">
              a worktree's shade: how recently it was used · point at a run for its terminal, click it for its
              background work
            </span>
          </p>
        )}
        {sel && (
          <section
            className={`${nx ? 'border-t border-line pt-3' : 'card'} max-h-[55vh] shrink-0 animate-[rise-in_260ms_var(--ease-out)] overflow-auto ${nx ? 'px-0 pb-1' : 'p-3.5'}`}
          >
            <p className="mb-2 flex items-center gap-2 text-meta font-medium text-fg-1">
              <span className="min-w-0 flex-1 truncate">{sel.label}</span>
              <button onClick={() => setPicked(undefined)} className="btn-ghost btn-sm">
                Close
              </button>
            </p>
            <Missions key={sel.key} r={sel} toast={toast} />
          </section>
        )}
      </div>
    </main>
  )
}
