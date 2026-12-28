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
  GitPullRequest,
  Inbox,
  Layers,
  Play,
  TerminalSquare,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Badge } from '../../design/Badge.tsx'
import { Dot } from '../../design/Dot.tsx'
import { ago } from '../../time.ts'
import { elapsed, hostName, lineOf, machineTone, stateWord, type AgentRow } from './agentRows.ts'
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
  // more than the pane holds: the canvas scrolls, and keeps the page's own air under its last row (--dock-room, shell.css)
  const tall = g.used > g.h ? `calc(${g.used}px + var(--dock-room))` : '100%'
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
          D={D}
          on={n.id === sel}
          focusable={n.id === (cursor ?? sel)}
          dim={off(n)}
          onEnter={() => enter(n.id)}
          onLeave={leave}
          onPick={() => onPick(n.id)}
          onFocus={() => onCursor(n.id)}
          headH={n.kind === 'machine' && !g.strip ? g.headH : undefined}
        >
          {n.kind === 'machine' ? (
            g.strip ? (
              <StripHead n={n} />
            ) : (
              <MachineHead n={n} h={g.headH} />
            )
          ) : n.kind === 'slot' ? (
            g.strip ? (
              <span
                aria-hidden
                className={`block size-full rounded-chip ${n.slot!.busy ? 'bg-run' : 'bg-fill-strong'}`}
              />
            ) : (
              <SlotRow n={n} D={D} />
            )
          ) : n.kind === 'free' ? (
            <span className="g-line text-meta text-fg-3">
              <Dot />
              <span className="nums">{g.idle ? `+${n.count} more` : `${n.count} free`}</span>
            </span>
          ) : n.kind === 'agent' || n.kind === 'side' ? (
            <AgentCard row={n.row!} side={n.kind === 'side'} D={D} now={now} w={n.w} />
          ) : n.kind === 'kid' ? (
            <KidChip k={n.kid!} D={D} w={n.w} />
          ) : n.kind === 'queue' || n.kind === 'nowt' ? (
            <Stub n={n} D={D} />
          ) : (
            <span className="g-line text-meta text-fg-3">
              <Check aria-hidden className="size-3.5 shrink-0 text-ok-text" />
              <span className="nums">{n.w < 120 ? `+${n.count}` : `+${n.count} finished`}</span>
            </span>
          )}
        </Node>
      ))}
      {tagged && <HoverTag n={tagged} g={g} now={now} proc={procOf(tagged)} />}
    </div>
  )
}

/** One node: a box at its place that a click or Enter picks. Its look is agents.css's, by its kind: a soft box (a
 *  machine, an agent), a row (a worktree), a chip (what an agent started). Picked: the accent wash; never an outline. */
function Node({
  n,
  D,
  on,
  focusable,
  dim,
  onEnter,
  onLeave,
  onPick,
  onFocus,
  headH,
  children,
}: {
  n: GNode
  /** a machine that holds its worktrees' rows: the height of its heading, which is the part that is pressed */
  headH?: number
  D: Graph['density']
  on: boolean
  focusable: boolean
  dim: boolean
  onEnter: () => void
  onLeave: () => void
  onPick: () => void
  onFocus: () => void
  children: ReactNode
}) {
  const machine = n.kind === 'machine'
  const box = (
    <div
      role="button"
      tabIndex={focusable ? 0 : -1}
      data-node={n.id}
      data-kind={headH === undefined ? n.kind : 'machine-head'}
      data-density={D}
      data-down={machine && headH === undefined && !n.machine!.up ? '' : undefined}
      data-ended={n.kid?.ended ? '' : undefined}
      data-queued={n.row?.mark === 'queued' ? '' : undefined}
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
      style={{ transform: `translate(${n.x}px, ${n.y}px)`, width: n.w, height: headH ?? n.h }}
      className={`g-node cursor-pointer overflow-hidden outline-none ${dim ? 'g-dim' : ''} ${n.row?.vanishedAt || n.kid?.ended ? 'g-gone' : ''} ${n.kind === 'finished' || n.row?.mark === 'finished' ? 'opacity-70' : ''}`}
    >
      {children}
    </div>
  )
  if (headH === undefined) return box
  // a machine's box holds its worktrees' rows, each pressed by itself: the box is only the ground they stand on, and
  // its heading is what picks the machine (a control is never under another)
  return (
    <>
      <div
        aria-hidden
        data-kind="machine"
        data-frame=""
        data-on={on ? '' : undefined}
        data-down={!n.machine!.up ? '' : undefined}
        style={{ transform: `translate(${n.x}px, ${n.y}px)`, width: n.w, height: n.h }}
        className={`g-node ${dim ? 'g-dim' : ''}`}
      />
      {box}
    </>
  )
}
const labelOf = (n: GNode) =>
  n.kind === 'machine'
    ? `Machine ${n.machine!.name}${n.machine!.up ? '' : ', down'}`
    : n.kind === 'slot'
      ? `Worktree ${slotName(n.slot!)}${n.slot!.busy ? ', in use' : ', free'}`
      : n.kind === 'agent' || n.kind === 'side'
        ? `${n.row!.ref} ${n.row!.title}: ${stateWord(n.row!)}`
        : n.kind === 'kid'
          ? `${n.kid!.kind}: ${n.kid!.label}`
          : n.kind === 'free'
            ? `${n.count} more worktrees`
            : n.kind === 'finished'
              ? `${n.count} finished`
              : n.kind === 'queue'
                ? 'Queue'
                : 'No worktree'

// ---- agents -----------------------------------------------------------------------------------------------------------
/** The state as the design's dot: working breathes, waiting (on a check, in the queue) is hollow, the rest filled in the
 *  tone of what it means. */
export function Ring({ row }: { row: AgentRow; size?: string }) {
  const m = row.vanishedAt ? 'finished' : row.mark
  return m === 'working' ? (
    <Dot tone="run" live />
  ) : m === 'queued' ? (
    <Dot tone="idle" hollow />
  ) : m === 'asks' || m === 'silent' ? (
    <Dot tone="wait" />
  ) : m === 'failed' ? (
    <Dot tone="fail" />
  ) : m === 'finished' ? (
    <Dot tone="ok" />
  ) : (
    <Dot tone="run" hollow />
  )
}
const askWord = (r: AgentRow) =>
  r.vanishedAt
    ? undefined
    : r.mark === 'asks'
      ? 'asks you'
      : r.mark === 'silent'
        ? 'not responding'
        : r.mark === 'failed'
          ? 'failed'
          : undefined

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
  return <Icon aria-label={word} className="size-3.5 shrink-0 text-fg-3" />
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
  const badge = ask && (
    <Badge tone={row.mark === 'failed' ? 'fail' : 'wait'} size="micro">
      {ask}
    </Badge>
  )
  const ref = (cls: string) => (
    <span className={`shrink-0 truncate font-mono text-meta text-fg-3 ${cls}`}>{row.ref}</span>
  )
  const time = <span className="nums shrink-0 text-meta text-fg-3">{clock}</span>
  if (D === 'dots')
    return (
      <span className="g-line">
        <Ring row={row} />
        {ref(w >= 150 ? 'max-w-20' : 'min-w-0')}
        {w >= 150 && <span className="min-w-0 flex-1 truncate text-meta text-fg-1">{row.title}</span>}
        {w >= 200 && time}
      </span>
    )
  if (D === 'compact')
    return (
      <span className="g-line">
        <Ring row={row} />
        <KindIcon row={row} />
        {ref('max-w-24')}
        {w - (ask ? 70 : 0) >= 200 ? (
          <span className="min-w-0 flex-1 truncate text-small font-medium text-fg-1">{row.title}</span>
        ) : (
          <span className="flex-1" />
        )}
        {badge}
        {time}
      </span>
    )
  return (
    <span className="flex h-full flex-col justify-center gap-0.5 px-3">
      <span className="flex h-4 items-center gap-2">
        <Ring row={row} />
        <KindIcon row={row} />
        {ref('max-w-32')}
        {badge}
        <span className="flex-1" />
        {row.run.costUsd != null && !side && (
          <span className="nums shrink-0 text-meta text-fg-4">${row.run.costUsd.toFixed(2)}</span>
        )}
        {time}
      </span>
      <span className="block truncate text-small font-medium text-fg-1">{row.title}</span>
    </span>
  )
}

// ---- what an agent started --------------------------------------------------------------------------------------------
function KidChip({ k, D, w }: { k: KidNode; D: Graph['density']; w: number }) {
  const words = D !== 'dots' || w >= 70
  const Icon = KID_ICON[k.kind]
  const tone = k.failed ? 'text-fail-text' : k.live ? 'text-fg-2' : 'text-fg-4'
  if (k.kind === 'more')
    return <span className="g-line nums justify-center text-meta font-medium text-fg-3">{k.label}</span>
  return (
    <span className={`g-line ${words ? '' : 'justify-center'}`}>
      {k.live && !k.failed && k.kind !== 'watch' ? (
        <Dot tone="run" live />
      ) : k.failed ? (
        <Dot tone="fail" />
      ) : (
        Icon && <Icon aria-hidden className={`size-3.5 shrink-0 ${tone}`} />
      )}
      {words && (
        <span
          className={`min-w-0 flex-1 truncate ${k.kind === 'agent' || k.kind === 'watch' ? 'text-meta' : 'font-mono text-micro'} ${k.failed ? 'text-fail-text' : k.live ? 'text-fg-2' : 'text-fg-4'}`}
        >
          {k.label}
        </span>
      )}
      {words && Icon && k.live && !k.failed && k.kind !== 'watch' && (
        <Icon aria-hidden className="size-3.5 shrink-0 text-fg-4" />
      )}
    </span>
  )
}

// ---- machines and worktrees -------------------------------------------------------------------------------------------
/** A machine's heading, one line: its dot, its name, then how many of its worktrees are in use, or Down. */
function MachineHead({ n, h }: { n: GNode; h: number }) {
  const m = n.machine!
  return (
    <span className="g-head" style={{ height: h }}>
      <Dot tone={machineTone(m)} />
      <span className={`min-w-0 flex-1 truncate text-small font-semibold ${m.up ? 'text-fg-1' : 'text-fg-3'}`}>
        {hostName(m.name)}
      </span>
      {m.jobs && <Briefcase aria-label="Jobs run here" className="size-3.5 shrink-0 text-fg-3" />}
      {m.up ? (
        <span className="nums shrink-0 text-meta text-fg-3">
          {m.inUse}/{m.total}
        </span>
      ) : (
        <Badge tone={m.jobs ? 'wait' : 'idle'} size="micro">
          Down
        </Badge>
      )}
    </span>
  )
}
/** A machine in the strip along the top (a narrow pane): its name, then its worktrees as squares at the right. */
function StripHead({ n }: { n: GNode }) {
  const m = n.machine!
  return (
    <span className="g-line">
      <Dot tone={machineTone(m)} />
      <span className={`min-w-0 max-w-1/2 truncate text-small font-semibold ${m.up ? 'text-fg-1' : 'text-fg-3'}`}>
        {hostName(m.name)}
      </span>
      {m.up ? (
        <span className="nums shrink-0 text-meta text-fg-3">
          {m.inUse}/{m.total}
        </span>
      ) : (
        <Badge tone={m.jobs ? 'wait' : 'idle'} size="micro">
          Down
        </Badge>
      )}
      {m.jobs && <Briefcase aria-label="Jobs run here" className="size-3.5 shrink-0 text-fg-3" />}
    </span>
  )
}
/** A worktree, a row in its machine: held (the run tone) or free, its name and its repository. */
function SlotRow({ n, D }: { n: GNode; D: Graph['density'] }) {
  const x = n.slot!,
    held = x.busy
  const name = x.adhoc ? (x.path.split('/').pop() ?? x.path) : `Pool ${x.slot}`
  return (
    <span className="g-line">
      <Dot tone={held ? 'run' : 'idle'} hollow={!held} />
      <span
        className={`min-w-0 truncate ${D === 'dots' ? 'text-meta' : 'text-small'} ${held ? 'text-fg-1' : 'text-fg-2'}`}
      >
        {name}
      </span>
      <span className="min-w-0 flex-1 truncate text-meta text-fg-3">{x.repo.split('/').pop()}</span>
      {x.adhoc && D === 'comfortable' && <span className="shrink-0 text-meta text-fg-4">own</span>}
    </span>
  )
}
function Stub({ n, D }: { n: GNode; D: Graph['density'] }) {
  const Icon = n.kind === 'queue' ? Clock : Inbox
  return (
    <span className="g-line text-meta text-fg-3">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate font-medium">{n.kind === 'queue' ? 'Queue' : 'No worktree'}</span>
      {D !== 'dots' && <span className="nums shrink-0 text-fg-4">{n.count || ''}</span>}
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
