// The graph itself: one SVG of wires under absolutely placed nodes, every box from graph.ts. Nothing here decides where a
// thing goes; it draws what the layout says, lights a lineage, dims what the filter leaves out, and says what a node is
// when the pointer rests on it (a tag inside the canvas, never a popover: the keys keep working).
import {
  Bot,
  Briefcase,
  Check,
  CircleDot,
  Clock,
  CornerDownRight,
  Eye,
  FolderGit2,
  GitPullRequest,
  Inbox,
  Layers,
  Monitor,
  Play,
  TerminalSquare,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ago } from '../../time.ts'
import { elapsed, lineOf, stateWord, type AgentRow } from './agentRows.ts'
import { slotName, type GEdge, type GNode, type Graph, type KidNode } from './graph.ts'
import './agents.css'

export type Proc = { cpu: number; mb: number; alive: boolean }
type Props = {
  g: Graph
  now: number
  lit?: Set<string> // what is lit (a hovered or picked lineage, a state from the overview); the rest dims
  match?: (n: GNode) => boolean // the filter: what doesn't match dims, nothing moves
  sel?: string
  cursor?: string
  onHover: (id?: string) => void
  onPick: (id: string) => void
  onCursor: (id: string) => void
  procOf: (n: GNode) => Proc | undefined
}

const KID_ICON = {
  agent: Bot,
  shell: TerminalSquare,
  detached: TerminalSquare,
  job: Play,
  watch: Eye,
  more: undefined,
} as const

/** What a scrolling graph leaves under its last row: the chat box and the gap above it, so the end is never behind it. */
const DOCK_CLEAR = 116

export function GraphView({ g, now, lit, match, sel, cursor, onHover, onPick, onCursor, procOf }: Props) {
  const [tag, setTag] = useState<string>()
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(rest.current), [])
  const off = (n: GNode) => (lit ? !lit.has(n.id) : false) || (match ? !match(n) : false)
  const edgeOff = (e: GEdge) =>
    (lit ? !(lit.has(e.from) && lit.has(e.to)) : false) ||
    (match ? !(match(g.byId.get(e.to)!) || match(g.byId.get(e.from)!)) : false)
  const enter = (id: string) => {
    onHover(id)
    clearTimeout(rest.current)
    rest.current = setTimeout(() => setTag(id), 450)
  }
  const leave = () => {
    onHover(undefined)
    clearTimeout(rest.current)
    setTag(undefined)
  }
  const D = g.density
  // more than the pane holds: the canvas scrolls, and its end clears the chat box
  const tall = g.used > g.h ? g.used + DOCK_CLEAR : '100%'
  const tagged = tag ? g.byId.get(tag) : undefined

  return (
    <div
      className="relative w-full"
      style={{ transform: `translateX(${g.ox}px)`, height: tall }}
      onPointerLeave={leave}
    >
      <svg aria-hidden className="pointer-events-none absolute inset-0" width={g.w} height="100%">
        {g.edges
          .filter((e) => e.kind !== 'contain')
          .map((e) => {
            const dim = edgeOff(e),
              on = !!lit && !dim
            const cls = `g-wire ${e.fail ? 'fail' : e.live ? 'live' : ''} ${e.quiet && !e.fail ? 'quiet' : ''} ${on ? 'lit' : ''} ${dim ? 'g-dim' : ''}`
            return (
              <g key={e.id}>
                <path className={cls} d={e.d} style={{ d: `path('${e.d}')` } as CSSProperties} />
                {e.live && !e.fail && !e.quiet && (
                  <path
                    className={`g-pulse ${dim ? 'g-dim' : ''}`}
                    d={e.d}
                    pathLength={100}
                    style={{ d: `path('${e.d}')` } as CSSProperties}
                  />
                )}
              </g>
            )
          })}
      </svg>
      {g.nodes.map((n) => (
        <Node
          key={n.id}
          n={n}
          on={n.id === sel}
          focusable={n.id === (cursor ?? sel)}
          dim={off(n)}
          lit={!!lit?.has(n.id) && n.id !== sel}
          onEnter={() => enter(n.id)}
          onLeave={leave}
          onPick={() => onPick(n.id)}
          onFocus={() => onCursor(n.id)}
        >
          {n.kind === 'machine' ? (
            g.strip ? (
              <StripHead n={n} />
            ) : (
              <MachineHead n={n} D={D} />
            )
          ) : n.kind === 'slot' ? (
            g.strip ? (
              <span
                aria-hidden
                style={{ opacity: n.heat }}
                className={`block size-full rounded-chip ${n.slot!.busy ? 'bg-run' : n.slot!.adhoc ? 'border border-dashed border-fg-3' : 'border border-fg-3'}`}
              />
            ) : (
              <SlotChip n={n} D={D} />
            )
          ) : n.kind === 'free' ? (
            <span className="flex h-full items-center gap-1.5 px-2 text-micro text-fg-4">
              <span className="flex gap-0.5">
                {Array.from({ length: Math.min(3, n.count!) }, (_, i) => (
                  <span key={i} className="size-2 rounded-chip border border-fg-4/60" />
                ))}
              </span>
              {n.count} free
            </span>
          ) : n.kind === 'agent' || n.kind === 'side' ? (
            <AgentCard row={n.row!} side={n.kind === 'side'} D={D} now={now} w={n.w} />
          ) : n.kind === 'kid' ? (
            <KidChip k={n.kid!} D={D} w={n.w} />
          ) : n.kind === 'queue' || n.kind === 'nowt' ? (
            <Stub n={n} D={D} />
          ) : (
            <span className="flex h-full items-center gap-1.5 px-2.5 text-meta text-fg-3">
              <Check aria-hidden className="size-3.5 text-ok-text" />
              {n.w < 120 ? `+${n.count}` : `+${n.count} finished`}
            </span>
          )}
        </Node>
      ))}
      {tagged && <HoverTag n={tagged} g={g} now={now} proc={procOf(tagged)} />}
    </div>
  )
}

/** One node: a box at its place that a click or Enter picks. Selected: the accent ring; lit: a quiet one. */
function Node({
  n,
  on,
  focusable,
  dim,
  lit,
  onEnter,
  onLeave,
  onPick,
  onFocus,
  children,
}: {
  n: GNode
  on: boolean
  focusable: boolean
  dim: boolean
  lit: boolean
  onEnter: () => void
  onLeave: () => void
  onPick: () => void
  onFocus: () => void
  children: ReactNode
}) {
  const machine = n.kind === 'machine'
  const look = machine
    ? 'rounded-card border border-line bg-surface-1/50'
    : n.kind === 'agent' || n.kind === 'side'
      ? cardLook(n.row!)
      : n.kind === 'kid'
        ? kidLook(n.kid!)
        : n.kind === 'slot'
          ? 'rounded-ctl hover:bg-fill'
          : n.kind === 'free'
            ? 'rounded-ctl hover:bg-fill'
            : n.kind === 'finished'
              ? 'rounded-ctl border border-line bg-surface-1 hover:border-line-strong'
              : 'rounded-ctl border border-dashed border-line-strong hover:bg-fill'
  const ring = on
    ? 'outline-2 outline-offset-2 outline-accent'
    : lit
      ? 'outline-1 outline-offset-1 outline-fg-4/60'
      : ''
  return (
    <div
      role="button"
      tabIndex={focusable ? 0 : -1}
      data-node={n.id}
      aria-label={labelOf(n)}
      aria-pressed={on}
      onPointerEnter={onEnter}
      onPointerLeave={machine ? undefined : onLeave}
      onClick={(e) => {
        e.stopPropagation()
        onPick()
      }}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPick()
        }
      }}
      style={{ transform: `translate(${n.x}px, ${n.y}px)`, width: n.w, height: n.h }}
      className={`g-node cursor-pointer overflow-hidden outline-none focus-visible:outline-2 focus-visible:outline-accent/70 ${look} ${ring} ${dim ? 'g-dim' : ''} ${n.row?.vanishedAt || n.kid?.ended ? 'g-gone' : ''} ${n.kind === 'finished' || n.row?.mark === 'finished' ? 'opacity-70' : ''}`}
    >
      {children}
    </div>
  )
}
const labelOf = (n: GNode) =>
  n.kind === 'machine'
    ? `Machine ${n.machine!.name}`
    : n.kind === 'slot'
      ? `Worktree ${slotName(n.slot!)}`
      : n.kind === 'agent' || n.kind === 'side'
        ? `${n.row!.ref} ${n.row!.title}: ${stateWord(n.row!)}`
        : n.kind === 'kid'
          ? `${n.kid!.kind}: ${n.kid!.label}`
          : n.kind === 'free'
            ? `${n.count} free worktrees`
            : n.kind === 'finished'
              ? `${n.count} finished`
              : n.kind === 'queue'
                ? 'Queue'
                : 'No worktree'

// ---- agents -----------------------------------------------------------------------------------------------------------
const cardLook = (r: AgentRow) => {
  // one border for every run: its state is the dot and the badge, never the outline
  return `rounded-ctl border bg-surface-1 shadow-e1 hover:border-line-strong ${r.mark === 'queued' ? 'border-dashed border-line-strong' : 'border-line'}`
}
/** The state ring: filled and breathing while it works, hollow while it waits, the wait or fail tone when it needs you. */
export function Ring({ row, size = 'size-2.5' }: { row: AgentRow; size?: string }) {
  const m = row.vanishedAt ? 'finished' : row.mark
  const cls =
    m === 'working'
      ? 'bg-run g-ring-live'
      : m === 'queued'
        ? 'border border-dashed border-fg-3'
        : m === 'asks'
          ? 'bg-wait'
          : m === 'failed'
            ? 'bg-fail'
            : m === 'finished'
              ? 'bg-ok/70'
              : 'border-2 border-run/70'
  return <span aria-hidden className={`${size} shrink-0 rounded-full ${cls}`} />
}
const askWord = (r: AgentRow) =>
  r.vanishedAt ? undefined : r.mark === 'asks' ? 'asks you' : r.mark === 'failed' ? 'failed' : undefined

/** What a run works on, as the lists show it: a pull request, a ticket, a stack, a side quest, or a run of its own. */
export const workKind = (
  row: Pick<AgentRow, 'ref' | 'depth'> & { run: { kind: string } },
): { Icon: LucideIcon; word: string } =>
  row.depth === 1
    ? { Icon: CornerDownRight, word: 'Side quest' }
    : row.run.kind === 'pr'
      ? { Icon: GitPullRequest, word: 'Pull request' }
      : row.ref === 'stack'
        ? { Icon: Layers, word: 'Stack' }
        : /^[A-Z][A-Z0-9]*-\d+/.test(row.ref)
          ? { Icon: CircleDot, word: 'Ticket' }
          : { Icon: Play, word: 'Run' }
function KindIcon({ row }: { row: AgentRow }) {
  const { Icon, word } = workKind(row)
  return <Icon aria-label={word} className="size-3 shrink-0 text-fg-3" />
}

function AgentCard({
  row,
  side,
  D,
  now,
  w,
}: {
  row: AgentRow
  side: boolean
  D: Graph['density']
  now: number
  w: number
}) {
  const ask = askWord(row),
    clock = row.vanishedAt ? 'ended' : elapsed(row.run.since, now)
  const askEl = ask && (
    <span
      className={`shrink-0 rounded-chip px-1 text-micro font-medium ${row.mark === 'failed' ? 'bg-fail/15 text-fail-text' : 'bg-wait/15 text-wait-text'}`}
    >
      {ask}
    </span>
  )
  if (D === 'dots')
    return (
      <span className="flex h-full items-center gap-1.5 px-1.5">
        <Ring row={row} size="size-2" />
        <span className={`min-w-0 truncate font-mono text-micro text-fg-2 ${w >= 150 ? 'shrink-0 max-w-20' : ''}`}>
          {row.ref}
        </span>
        {w >= 150 && <span className="min-w-0 flex-1 truncate text-micro text-fg-1">{row.title}</span>}
        {w >= 200 && <span className="shrink-0 text-micro tabular-nums text-fg-4">{clock}</span>}
      </span>
    )
  if (D === 'compact')
    return (
      <span className="flex h-full items-center gap-2 px-2">
        <Ring row={row} size="size-2" />
        <KindIcon row={row} />
        <span className="max-w-24 shrink-0 truncate font-mono text-micro text-fg-3">{row.ref}</span>
        {w - (ask ? 70 : 0) >= 200 ? (
          <span className={`min-w-0 flex-1 truncate ${side ? 'text-meta' : 'text-small'} text-fg-1`}>{row.title}</span>
        ) : (
          <span className="flex-1" />
        )}
        {askEl}
        <span className="shrink-0 text-micro tabular-nums text-fg-4">{clock}</span>
      </span>
    )
  return (
    <span className="flex h-full flex-col justify-center gap-0.5 px-2.5">
      <span className="flex h-4 items-center gap-2">
        <Ring row={row} />
        <KindIcon row={row} />
        <span className="max-w-32 shrink-0 truncate font-mono text-micro leading-4 text-fg-3">{row.ref}</span>
        {askEl}
        <span className="flex-1" />
        {row.run.costUsd != null && !side && (
          <span className="shrink-0 text-micro tabular-nums text-fg-4">${row.run.costUsd.toFixed(2)}</span>
        )}
        <span className="shrink-0 text-micro tabular-nums text-fg-3">{clock}</span>
      </span>
      <span className={`block truncate ${side ? 'text-meta' : 'text-small'} font-medium leading-5 text-fg-1`}>
        {row.title}
      </span>
    </span>
  )
}

// ---- what an agent started --------------------------------------------------------------------------------------------
const kidLook = (k: KidNode) =>
  `rounded-chip border ${k.live || k.failed ? 'border-line bg-surface-1' : 'border-line bg-transparent'} hover:border-line-strong`
function KidChip({ k, D, w }: { k: KidNode; D: Graph['density']; w: number }) {
  const words = D !== 'dots' || w >= 70
  const Icon = KID_ICON[k.kind]
  const tone = k.failed ? 'text-fail-text' : k.live ? 'text-run-text' : 'text-fg-4'
  if (k.kind === 'more')
    return (
      <span className="flex h-full items-center justify-center px-1.5 text-micro font-medium text-fg-3">{k.label}</span>
    )
  return (
    <span className={`flex h-full items-center gap-1.5 ${words ? 'px-2' : 'justify-center'}`}>
      {Icon && (
        <span className="relative grid shrink-0 place-items-center">
          <Icon aria-hidden className={`size-3.5 ${tone}`} />
          {k.live && D !== 'dots' && k.kind !== 'watch' && (
            <span
              aria-hidden
              className="absolute -right-0.5 -top-0.5 size-1.5 animate-pulse rounded-full bg-run motion-reduce:animate-none"
            />
          )}
        </span>
      )}
      {words && (
        <span
          className={`min-w-0 flex-1 truncate ${k.kind === 'agent' || k.kind === 'watch' ? (D === 'dots' ? 'text-micro' : 'text-meta') : 'font-mono text-micro'} ${k.failed ? 'text-fail-text' : k.live ? 'text-fg-2' : 'text-fg-4'}`}
        >
          {k.label}
        </span>
      )}
    </span>
  )
}

// ---- machines and worktrees -------------------------------------------------------------------------------------------
function MachineHead({ n, D }: { n: GNode; D: Graph['density'] }) {
  const m = n.machine!
  const dot = (
    <Monitor aria-hidden className={`size-3.5 shrink-0 ${m.up ? 'text-ok' : m.jobs ? 'text-wait' : 'text-fg-4'}`} />
  )
  const use = (
    <span className="shrink-0 text-micro tabular-nums text-fg-3">
      {m.inUse} / {m.total}
    </span>
  )
  const jobs = m.jobs && <Briefcase aria-hidden className="size-3 shrink-0 text-fg-3" />
  if (D === 'dots')
    return (
      <span className="flex h-4 items-center gap-1.5 px-2 pt-1.5">
        {dot}
        <span className="min-w-0 flex-1 truncate text-meta font-semibold text-fg-1">{m.name}</span>
        {jobs}
        {use}
      </span>
    )
  if (D === 'compact')
    return (
      <span className="flex flex-col gap-1 px-2 pt-2">
        <span className="flex h-4 items-center gap-1.5">
          {dot}
          <span className="min-w-0 flex-1 truncate text-meta font-semibold text-fg-1">{m.name}</span>
          {jobs}
        </span>
        <span className="truncate pl-3.5 text-micro tabular-nums text-fg-3">
          {m.inUse} of {m.total} in use
          {!m.up && <span className={m.jobs ? 'text-wait-text' : 'text-fg-4'}> · down</span>}
          {m.jobs && ' · jobs'}
        </span>
      </span>
    )
  return (
    <span className="flex flex-col gap-0.5 px-2.5 pt-2">
      <span className="flex min-h-4 items-start gap-2">
        <span className="flex h-4 shrink-0 items-center">{dot}</span>
        <span className="line-clamp-2 min-w-0 flex-1 break-all text-small font-semibold leading-4 text-fg-1">
          {m.name}
        </span>
      </span>
      <span className="flex h-4 items-center gap-1.5 pl-4 text-micro text-fg-3">
        <span className="tabular-nums">
          {m.inUse} / {m.total} in use
        </span>
        {!m.up && <span className={m.jobs ? 'text-wait-text' : 'text-fg-4'}>· down</span>}
        {m.jobs && (
          <span className="flex items-center gap-1 text-fg-3">
            · <Briefcase aria-hidden className="size-3" />
            jobs
          </span>
        )}
      </span>
    </span>
  )
}
/** A machine in the strip along the top (a narrow pane): its name, then its worktrees as squares at the right. */
function StripHead({ n }: { n: GNode }) {
  const m = n.machine!
  return (
    <span className="flex h-full items-center gap-2 px-2">
      <Monitor aria-hidden className={`size-3.5 shrink-0 ${m.up ? 'text-ok' : m.jobs ? 'text-wait' : 'text-fg-4'}`} />
      <span className="min-w-0 max-w-1/2 truncate text-meta font-semibold text-fg-1">{m.name}</span>
      <span className="shrink-0 text-micro tabular-nums text-fg-3">
        {m.inUse} / {m.total}
      </span>
      {m.jobs && <Briefcase aria-hidden className="size-3 shrink-0 text-fg-3" />}
    </span>
  )
}
function SlotChip({ n, D }: { n: GNode; D: Graph['density'] }) {
  const x = n.slot!,
    held = x.busy
  const name = x.adhoc ? (x.path.split('/').pop() ?? x.path) : D === 'dots' ? `${x.slot}` : `pool ${x.slot}`
  return (
    <span className="flex h-full items-center gap-2 px-1.5">
      <FolderGit2
        aria-hidden
        style={{ opacity: n.heat }}
        className={`size-3 shrink-0 ${held ? 'text-run' : 'text-fg-4'}`}
      />
      <span className={`min-w-0 flex-1 truncate font-mono text-micro ${held ? 'text-fg-2' : 'text-fg-4'}`}>
        {name}
        <span className="text-fg-4"> · {x.repo.split('/').pop()}</span>
      </span>
      {x.adhoc && D === 'comfortable' && <span className="shrink-0 text-micro text-fg-4">own</span>}
    </span>
  )
}
function Stub({ n, D }: { n: GNode; D: Graph['density'] }) {
  const Icon = n.kind === 'queue' ? Clock : Inbox
  return (
    <span className="flex h-full items-center gap-1.5 px-2 text-meta text-fg-3">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{n.kind === 'queue' ? 'Queue' : 'No worktree'}</span>
      {D !== 'dots' && <span className="shrink-0 text-micro tabular-nums text-fg-4">{n.count || ''}</span>}
    </span>
  )
}

// ---- the tag a resting pointer shows ----------------------------------------------------------------------------------
function HoverTag({ n, g, now, proc }: { n: GNode; g: Graph; now: number; proc?: Proc }) {
  const W = 248
  const right = n.x + n.w + 10 + W <= g.w
  const x = right ? n.x + n.w + 10 : Math.max(4, n.x - W - 10)
  const y = Math.min(Math.max(4, n.y), g.h - 96)
  const lines: ReactNode[] = []
  if (n.row) {
    lines.push(
      <b key="t" className="font-medium text-fg-1">
        {n.row.ref} {n.row.title}
      </b>,
      <span key="s">{lineOf(n.row, now)}</span>,
    )
  } else if (n.kid) {
    const k = n.kid
    lines.push(
      <b key="t" className={`font-medium ${k.kind === 'agent' || k.kind === 'watch' ? '' : 'font-mono'} text-fg-1`}>
        {k.watch ? (k.watch.run ?? `${k.watch.check}, then ${k.watch.then}`) : (k.task?.cmd ?? k.label)}
      </b>,
    )
    lines.push(
      <span key="s">
        {k.kind === 'more'
          ? 'More of what it started: pick its agent to see them all'
          : k.failed
            ? `Failed: ${k.watch?.error}`
            : `${k.kind === 'agent' ? 'Helper agent' : k.kind === 'job' ? 'Job' : k.kind === 'watch' ? 'Watch' : 'Command'}${k.task ? `, started ${ago(k.task.at, now)}` : ''}${k.ended ? ', ended' : ''}`}
      </span>,
    )
    if (proc?.alive)
      lines.push(
        <span key="p" className="tabular-nums">
          {proc.cpu}% CPU · {proc.mb} MB
        </span>,
      )
  } else if (n.slot) {
    const x = n.slot
    lines.push(
      <b key="t" className="font-mono font-medium text-fg-1">
        {slotName(x)}
      </b>,
      <span key="m">on {x.machine}</span>,
      <span key="s">
        {x.busy
          ? `in use${x.ref ? ` · ${x.ref.replace(/^origin\//, '')}` : ''}`
          : x.since
            ? `free · used ${ago(x.since, now)}`
            : 'free · never used'}
      </span>,
    )
  } else if (n.machine)
    lines.push(
      <b key="t" className="break-all font-medium text-fg-1">
        {n.machine.name}
      </b>,
      <span key="s">
        {n.machine.up ? 'Up' : 'Down'} · {n.machine.inUse} of {n.machine.total} worktrees in use
      </span>,
    )
  else return null
  return (
    <div
      aria-hidden
      style={{ transform: `translate(${x}px, ${y}px)`, width: W }}
      className="hover-card pointer-events-none absolute left-0 top-0 z-10 flex flex-col gap-0.5 p-2.5 text-meta leading-snug text-fg-3"
    >
      {lines.map((l, i) => (
        <span key={i} className="line-clamp-2 break-words">
          {l}
        </span>
      ))}
    </div>
  )
}
