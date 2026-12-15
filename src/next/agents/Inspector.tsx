// The inspector beside the graph: with nothing picked, the overview (how many in each state, each machine's worktrees);
// with a node picked, what it is and every control it has, as real buttons. What stops work asks twice (the arm).
// It never scrolls as a whole: only the terminals at its foot scroll, inside themselves.
import { KEYS } from '../../shortcuts.ts'
import {
  ArrowUpRight,
  Bot,
  Briefcase,
  Check,
  CircleDot,
  Copy,
  CornerDownRight,
  Ellipsis,
  Eye,
  FolderGit2,
  GitPullRequest,
  Layers,
  Monitor,
  Play,
  Square,
  SquareTerminal,
  TerminalSquare,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type Activity } from '../../lib.ts'
import { useFeed } from '../../live.ts'
import { useAct } from '../../act.ts'
import { useArm } from '../../arm.tsx'
import { useLive } from '../../query.ts'
import { ago, clock } from '../../time.ts'
import { baseOf, TermBlock, type Task } from '../../components/Running.tsx'
import { StopBtn } from '../../components/Background.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Button } from '../../design/Button.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import type { Tone } from '../../design/tone.ts'
import { pathOf } from '../shell/route.ts'
import {
  elapsed,
  feedKeyOf,
  holdsOf,
  lineOf,
  SECTIONS,
  stateWord,
  type AgentRow,
  type Held,
  type Host,
  type Mark,
  type Run,
  type SectionId,
  type Watch,
} from './agentRows.ts'
import { slotName, type GNode, type Graph, type KidNode } from './graph.ts'
import { Ring } from './Graph.tsx'

type Toast = (m: string, tone?: 'ok' | 'error') => void
export type Ctx = {
  g: Graph
  rows: AgentRow[]
  slots: Held[]
  hosts: Host[]
  jobsOn?: string
  now: number
  toast: Toast
  onPick: (id?: string) => void
  onOpen: (r: AgentRow) => void
  onLight: (ids?: Set<string>, pin?: boolean) => void
  onJobsOn: (h: Host) => void
}
const TONE_OF: Record<Mark, Tone> = {
  working: 'run',
  queued: 'wait',
  watching: 'run',
  job: 'run',
  finished: 'ok',
  failed: 'fail',
  asks: 'wait',
}
const canOpen = (r: AgentRow) => r.run.kind === 'pr' || (r.ref !== 'stack' && r.ref !== 'run')

/** The inspector's frame: a head of the shared height, then its body; `onClose` when it is a sheet over the graph. */
export function Inspector({ sel, ctx, onClose }: { sel?: string; ctx: Ctx; onClose?: () => void }) {
  // a run folded into "+N finished" has no node of its own: its pane all the same
  const n = sel ? (ctx.g.byId.get(sel) ?? (sel.startsWith('a:') ? folded(ctx, sel.slice(2)) : undefined)) : undefined
  const close = onClose && (
    <Button variant="ghost" size="sm" icon={X} label="Close" keys={KEYS.close} onClick={onClose} />
  )
  const body = !n ? (
    <Overview ctx={ctx} />
  ) : n.kind === 'agent' || n.kind === 'side' ? (
    <AgentPane key={n.id} row={n.row!} ctx={ctx} close={close} />
  ) : n.kind === 'kid' ? (
    <KidPane key={n.id} n={n} ctx={ctx} close={close} />
  ) : n.kind === 'slot' ? (
    <SlotPane key={n.id} x={n.slot!} ctx={ctx} close={close} />
  ) : n.kind === 'machine' || n.kind === 'free' ? (
    <MachinePane key={n.id} name={n.machine!.name} ctx={ctx} close={close} />
  ) : (
    <ListPane key={n.id} n={n} ctx={ctx} close={close} />
  )
  return <div className="flex h-full min-h-0 flex-col overflow-hidden">{body}</div>
}

const folded = (ctx: Ctx, key: string): GNode | undefined => {
  const row = ctx.rows.find((r) => r.key === key)
  return row && { id: `a:${key}`, kind: 'agent', x: 0, y: 0, w: 0, h: 0, col: 1, row, text: '' }
}

// ---- shared parts -----------------------------------------------------------------------------------------------------
const Head = ({
  kind,
  head,
  side,
  close,
}: {
  kind: ReactNode
  head: ReactNode
  side?: ReactNode
  close?: ReactNode
}) => (
  <header className="shrink-0 px-5 pt-3">
    <div className="flex h-6 items-center gap-2 text-meta text-fg-3">
      {kind}
      <span className="flex-1" />
      {side}
      {close}
    </div>
    <h2 className="mt-1 line-clamp-2 break-words text-body font-semibold leading-snug text-fg-1">{head}</h2>
  </header>
)
const Block = ({ name, children, className = '' }: { name: string; children: ReactNode; className?: string }) => (
  <section aria-label={name} className={`shrink-0 px-5 ${className}`}>
    <h3 className="label flex h-8 items-center text-fg-4">{name}</h3>
    {children}
  </section>
)
const Fact = ({ k, mono, children }: { k: string; mono?: boolean; children: ReactNode }) => (
  <p className="flex min-h-6 items-baseline gap-3 py-0.5 text-small">
    <span className="w-24 shrink-0 text-fg-4">{k}</span>
    <span className={`min-w-0 flex-1 break-all text-fg-2 ${mono ? 'font-mono text-meta' : ''}`}>{children}</span>
  </p>
)
/** A row that picks another node: the link between the inspector and the graph. */
const Pick = ({ id, ctx, children, right }: { id: string; ctx: Ctx; children: ReactNode; right?: ReactNode }) => (
  <Button
    variant="ghost"
    size="sm"
    onClick={() => ctx.onPick(id)}
    onPointerEnter={() => ctx.onLight(new Set([id]))}
    onPointerLeave={() => ctx.onLight(undefined)}
    className="w-full justify-start! gap-2 px-2! text-left font-normal"
  >
    <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
    {right}
  </Button>
)
const KID_ICON = {
  agent: Bot,
  shell: TerminalSquare,
  detached: TerminalSquare,
  job: Play,
  watch: Eye,
  more: Ellipsis,
} as const
const KID_WORD = {
  agent: 'Helper agent',
  shell: 'Background command',
  detached: 'Detached command',
  job: 'Job',
  watch: 'Watch',
  more: 'More',
} as const
const leftWords = (w: Watch, now: number) => {
  const left = Date.parse(w.until) - now
  return left > 0 ? `in ${elapsed(new Date(now - left).toISOString(), now)}` : 'time is up'
}

/** A run's background view (its commands' tails, cpu and memory), read while shown and when its run changes. */
function useBackground(run: Run | undefined) {
  const [v, setV] = useState<Task[]>()
  const base = run ? baseOf(run) : ''
  const read = useRef<() => void>(() => {})
  read.current = () => {
    if (run)
      void api(`${base}/background`).then(
        (x: { tasks: Task[] }) => setV(x.tasks),
        () => setV([]),
      )
  }
  useLive(run ? [`${base}/background`] : [], () => read.current(), 3000)
  return v
}

// ---- nothing picked: the overview -------------------------------------------------------------------------------------
function Overview({ ctx }: { ctx: Ctx }) {
  const live = ctx.rows.filter((r) => !r.vanishedAt)
  const [pinned, setPinned] = useState<SectionId>()
  const idsOf = (s: SectionId) =>
    new Set(
      ctx.g.nodes.filter((n) => n.row?.section === s || (s === 'finished' && n.kind === 'finished')).map((n) => n.id),
    )
  const machines = ctx.g.nodes.filter((n) => n.kind === 'machine')
  const DOT: Record<SectionId, string> = {
    needs: 'bg-wait',
    working: 'bg-run',
    queued: 'border border-dashed border-fg-3',
    waiting: 'border-2 border-run/70',
    finished: 'bg-ok/70',
  }
  return (
    <>
      <Head
        kind="Overview"
        head={live.length ? `${live.length} agent${live.length === 1 ? '' : 's'}` : 'Nothing is running'}
      />
      <Block name="By state" className="mt-2">
        <ul className="space-y-px">
          {SECTIONS.map((s) => {
            const k = live.filter((r) => r.section === s.id).length
            return (
              <li key={s.id}>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!k}
                  aria-pressed={pinned === s.id}
                  onPointerEnter={() => k && ctx.onLight(idsOf(s.id))}
                  onPointerLeave={() => ctx.onLight(pinned ? idsOf(pinned) : undefined)}
                  onClick={() => {
                    const next = pinned === s.id ? undefined : s.id
                    setPinned(next)
                    ctx.onLight(next ? idsOf(next) : undefined, true)
                  }}
                  className={`w-full justify-start! gap-2.5 px-2! font-normal ${pinned === s.id ? 'bg-fill' : ''}`}
                >
                  <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${DOT[s.id]}`} />
                  <span className={`flex-1 text-left ${k ? 'text-fg-1' : 'text-fg-4'}`}>{s.label}</span>
                  <span className={`tabular-nums ${k ? 'text-fg-2' : 'text-fg-4'}`}>{k}</span>
                </Button>
              </li>
            )
          })}
        </ul>
      </Block>
      <Block name="Machines" className="mt-3">
        <ul className="space-y-px">
          {machines.map((m) => (
            <li key={m.id}>
              <Pick
                id={m.id}
                ctx={ctx}
                right={
                  <span className="shrink-0 tabular-nums text-fg-3">
                    {m.machine!.inUse} / {m.machine!.total}
                  </span>
                }
              >
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${m.machine!.up ? 'bg-ok' : 'bg-fail'}`} />
                <span className="min-w-0 flex-1 truncate text-fg-1">{m.machine!.name}</span>
                {m.machine!.jobs && <Briefcase aria-hidden className="size-3 shrink-0 text-fg-3" />}
              </Pick>
            </li>
          ))}
        </ul>
        <p className="mt-2 px-2 text-meta text-fg-4">
          Worktrees in use, of all. <Briefcase aria-hidden className="inline size-3" /> marks where jobs run.
        </p>
        <ul
          aria-label="What the icons mean"
          className="mt-4 grid grid-cols-2 gap-x-3 gap-y-1.5 px-2 text-meta text-fg-3"
        >
          {(
            [
              [Monitor, 'Machine'],
              [FolderGit2, 'Worktree'],
              [GitPullRequest, 'Pull request'],
              [CircleDot, 'Ticket'],
              [Layers, 'Stack'],
              [CornerDownRight, 'Side quest'],
              [Play, 'Run'],
              [TerminalSquare, 'Command'],
              [Bot, 'Helper'],
              [Eye, 'Watch'],
            ] as const
          ).map(([Icon, word]) => (
            <li key={word} className="flex items-center gap-1.5">
              <Icon aria-hidden className="size-3 shrink-0" />
              {word}
            </li>
          ))}
        </ul>
      </Block>
    </>
  )
}

// ---- an agent ---------------------------------------------------------------------------------------------------------
function AgentPane({ row, ctx, close }: { row: AgentRow; ctx: Ctx; close?: ReactNode }) {
  const run = row.run,
    base = baseOf(run),
    { toast, now } = ctx
  const working = !row.vanishedAt && (run.state === 'running' || run.state === 'queued')
  const { armed, arm } = useArm()
  const stop = useAct(() => api(`${base}/cancel`, {}), {
    onDone: () => toast('Run stopped'),
    onError: (e) => toast(e.message, 'error'),
  })
  const resume = useAct(() => api(`${base}/resume-terminal`, {}) as Promise<{ opened?: boolean; command?: string }>, {
    onDone: (r) => {
      if (r.opened) toast('Opened the session in Terminal')
      else if (r.command)
        void navigator.clipboard?.writeText(r.command).then(
          () => toast('Resume command copied'),
          () => toast(r.command!),
        )
    },
    onError: (e) => toast(e.message, 'error'),
  })
  const hide = useAct(() => api(`${base}/dismiss`, {}), {
    onDone: () => toast('Hidden until requested again'),
    onError: (e) => toast(e.message, 'error'),
  })
  const copy = (text: string, said = 'Copied') =>
    void navigator.clipboard?.writeText(text).then(
      () => toast(said),
      () => toast('Could not copy', 'error'),
    )
  const tasks = useBackground(run.tasks + run.ended > 0 || !!run.kids?.length ? run : undefined)
  const holds = holdsOf(run, ctx.slots)
  const kids = ctx.g.nodes.filter((n) => n.kind === 'kid' && n.kid!.run === run.key && n.kid!.kind !== 'more')
  const parent = row.parent ? ctx.g.byId.get(`a:${row.parent}`) : undefined
  const more: MenuItem[] = [
    ...(run.session
      ? [
          {
            id: 'copy-resume',
            label: 'Copy the resume command',
            icon: SquareTerminal,
            onSelect: () => copy(`claude --resume ${run.session}`, 'Resume command copied'),
          },
        ]
      : []),
    { id: 'copy-ref', label: `Copy ${row.ref}`, icon: Copy, onSelect: () => copy(row.ref) },
    {
      id: 'copy-link',
      label: 'Copy link to this agent',
      icon: Copy,
      onSelect: () => copy(new URL(pathOf('agents', row.key), location.href).href),
    },
    ...(parent
      ? [
          {
            id: 'parent',
            label: `Show ${row.parentRef ?? 'the run it works for'}`,
            onSelect: () => ctx.onPick(parent.id),
          },
        ]
      : []),
    ...(run.kind === 'pr' && !working
      ? [
          {
            id: 'dismiss',
            label: 'Hide until requested again',
            hint: 'It leaves the lists until someone asks for it again',
            onSelect: () => void hide.run(),
          },
        ]
      : []),
  ]
  const live = (tasks ?? []).filter(
    (t) => t.kind !== 'agent' && (t.alive || (t.endedAt && now - Date.parse(t.endedAt) < 60_000)),
  )
  return (
    <>
      <Head
        kind={
          <>
            <Ring row={row} />
            <span className="font-mono">{row.ref}</span>
            <Badge tone={TONE_OF[row.vanishedAt ? 'finished' : row.mark]} size="micro">
              {stateWord(row)}
            </Badge>
          </>
        }
        side={
          <span className="tabular-nums">
            {elapsed(run.since, now)}
            {run.costUsd != null ? ` · $${run.costUsd.toFixed(2)}` : ''}
          </span>
        }
        head={row.title}
        close={close}
      />
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 pt-3">
        {canOpen(row) && (
          <Button variant="primary" size="sm" icon={ArrowUpRight} keys={KEYS.crit} onClick={() => ctx.onOpen(row)}>
            {run.kind === 'pr' ? 'Open the pull request' : 'Open the ticket'}
          </Button>
        )}
        {working && (
          <span data-stop className="contents">
            <Button
              variant="quiet"
              size="sm"
              tone="danger"
              icon={Square}
              keys={KEYS.stop}
              act={stop}
              armed={armed === 'run'}
              onClick={() => arm('run', () => void stop.run())}
            >
              {armed === 'run' ? 'Confirm' : 'Stop'}
            </Button>
          </span>
        )}
        {(run.session || working || run.state === 'done') && (
          <Button
            variant="ghost"
            size="sm"
            icon={SquareTerminal}
            label="Resume in Terminal"
            tip="Opens its session in Terminal"
            act={resume}
          />
        )}
        <Menu
          variant="ghost"
          size="sm"
          icon={Ellipsis}
          label="More about this agent"
          items={more}
          side="bottom"
          align="end"
        />
      </div>
      <Block name="Now" className="mt-1">
        <p className="line-clamp-2 min-h-10 text-small text-fg-2">{lineOf(row, now)}</p>
      </Block>
      <Steps run={run} />
      {(holds.length > 0 || kids.length > 0 || parent) && (
        <Block name="Holds and started">
          <ul className="max-h-48 space-y-px overflow-hidden">
            {parent && (
              <li>
                <Pick id={parent.id} ctx={ctx}>
                  <Ring row={parent.row!} size="size-2" />
                  <span className="truncate">
                    Works for {parent.row!.ref} {parent.row!.title}
                  </span>
                </Pick>
              </li>
            )}
            {holds.map((x) => (
              <li key={x.path}>
                <Pick
                  id={`s:${x.path}`}
                  ctx={ctx}
                  right={<span className="shrink-0 truncate text-meta text-fg-4">{x.machine.split('.')[0]}</span>}
                >
                  <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-chip ${x.busy ? 'bg-run' : 'border border-fg-3'}`}
                  />
                  <span className="truncate font-mono text-meta">{slotName(x)}</span>
                </Pick>
              </li>
            ))}
            {kids.map((k) => (
              <li key={k.id}>
                <KidRow n={k} ctx={ctx} />
              </li>
            ))}
          </ul>
        </Block>
      )}
      <Terminals
        tasks={live}
        base={base}
        toast={toast}
        expected={tasks ? 0 : Math.max(0, run.tasks - (run.helpers ?? 0))}
      />
    </>
  )
}
function KidRow({ n, ctx }: { n: GNode; ctx: Ctx }) {
  const k = n.kid!,
    Icon = KID_ICON[k.kind]
  return (
    <Pick
      id={n.id}
      ctx={ctx}
      right={
        <span className={`shrink-0 text-meta ${k.failed ? 'text-fail-text' : k.live ? 'text-run-text' : 'text-fg-4'}`}>
          {k.failed ? 'failed' : k.ended ? 'ended' : k.live ? 'live' : 'done'}
        </span>
      }
    >
      <Icon
        aria-hidden
        className={`size-3.5 shrink-0 ${k.failed ? 'text-fail-text' : 'text-fg-3'}`}
        style={{ marginLeft: k.depth * 14 }}
      />
      <span className={`truncate ${k.kind === 'agent' || k.kind === 'watch' ? '' : 'font-mono text-meta'}`}>
        {k.label}
      </span>
    </Pick>
  )
}

const STEP_ROWS = 5
/** The last five things the agent did, from its feed, live; always five rows tall. */
function Steps({ run }: { run: Run }) {
  const feed = useFeed(feedKeyOf(run))
  const last = feed.filter((a: Activity) => a.kind !== 'section' && a.kind !== 'result' && a.text).slice(-STEP_ROWS)
  return (
    <Block name="Last steps">
      <ul aria-busy={!last.length} className="h-35">
        {last.map((a, i) => (
          <li key={`${a.at}:${i}`} className="flex h-7 items-center gap-2 text-small">
            <span className="w-10 shrink-0 font-mono text-micro tabular-nums text-fg-4">{clock(a.at)}</span>
            <span
              className={`w-12 shrink-0 truncate text-meta ${a.kind === 'error' ? 'text-fail-text' : a.kind === 'denied' ? 'text-wait-text' : 'text-fg-3'}`}
            >
              {a.kind === 'tool'
                ? (a.tool ?? 'Tool')
                : a.kind === 'text'
                  ? 'Said'
                  : a.kind === 'error'
                    ? 'Failed'
                    : a.kind === 'denied'
                      ? 'Refused'
                      : a.kind === 'you'
                        ? 'You'
                        : 'Event'}
            </span>
            <span className="min-w-0 flex-1 truncate text-fg-2">
              {a.text.replace(/[*_`]{1,3}/g, '').replace(/\s+/g, ' ')}
            </span>
          </li>
        ))}
        {!last.length && <li className="flex h-7 items-center text-small text-fg-4">Nothing said yet</li>}
      </ul>
    </Block>
  )
}

/** The terminals at the foot: each live command's tail, with its Stop; the only part that scrolls, inside itself. */
function Terminals({ tasks, base, toast, expected }: { tasks: Task[]; base: string; toast: Toast; expected: number }) {
  if (!tasks.length && !expected) return <div className="min-h-0 flex-1" />
  return (
    <section aria-label="Terminals" className="mt-1 flex min-h-0 flex-1 flex-col px-5 pb-4">
      <h3 className="label flex h-8 shrink-0 items-center text-fg-4">Terminals</h3>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
        {!tasks.length &&
          Array.from({ length: expected }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
              <TermBlock cmd="…" live={false} meta="" preClass="h-20 overflow-auto" />
            </div>
          ))}
        {tasks.map((t) => (
          <Term key={t.id} t={t} base={base} toast={toast} />
        ))}
      </div>
    </section>
  )
}
function Term({ t, base, toast }: { t: Task; base: string; toast: Toast }) {
  return (
    <div className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
      <TermBlock
        cmd={t.cmd}
        live={t.alive}
        preClass="h-24 overflow-auto"
        meta={t.alive ? `${t.cpu}% · ${t.mb} MB` : t.endedAt ? `ended ${ago(t.endedAt)}` : 'ended'}
        text={t.tail ?? (t.output ? '' : "its output isn't written anywhere Concierge can read")}
      />
      {t.alive && (
        <div data-stop className="flex h-8 shrink-0 items-center justify-end px-1.5 pb-1">
          <StopBtn
            base={base}
            body={{ task: t.id }}
            what="it"
            toast={toast}
            k={t.id}
            label="Stop"
            labelArmed="confirm stop"
            className="btn-ghost btn-sm font-mono text-micro text-term-dim hover:text-term-err"
          >
            stop
          </StopBtn>
        </div>
      )}
    </div>
  )
}

// ---- what an agent started: a command, a helper, a job, a watch -------------------------------------------------------
function KidPane({ n, ctx, close }: { n: GNode; ctx: Ctx; close?: ReactNode }) {
  const k: KidNode = n.kid!,
    row = ctx.rows.find((r) => r.key === k.run),
    now = ctx.now
  const Icon = KID_ICON[k.kind]
  const bg = k.task || k.kind === 'more' ? row?.run : undefined
  const tasks = useBackground(bg)
  const t = k.task ? tasks?.find((x) => x.id === k.task!.id) : undefined
  const [tail, setTail] = useState<string>()
  const w = k.watch
  useEffect(() => {
    if (!w?.log) return
    let on = true,
      tm: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      void api(`/jobs/tail?log=${encodeURIComponent(w.log!)}${w.on ? `&on=${encodeURIComponent(w.on)}` : ''}`)
        .then(
          (v: { tail: string }) => {
            if (on) setTail(v.tail)
          },
          () => {},
        )
        .finally(() => {
          if (on) tm = setTimeout(read, 4000)
        })
    read()
    return () => {
      on = false
      clearTimeout(tm)
    }
  }, [w?.log, w?.on])
  const agent = row && (
    <Fact k="Started by">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => ctx.onPick(`a:${row.key}`)}
        className="-my-1 -ml-2 max-w-full font-normal"
      >
        <span className="truncate">
          {row.ref} {row.title}
        </span>
      </Button>
    </Fact>
  )
  const state = k.failed ? (
    <Badge tone="fail" size="micro">
      failed
    </Badge>
  ) : k.ended ? (
    <Badge tone="idle" size="micro">
      ended
    </Badge>
  ) : k.live ? (
    <Badge tone="run" size="micro" dot>
      live
    </Badge>
  ) : (
    <Badge tone="idle" size="micro">
      done
    </Badge>
  )
  if (k.kind === 'more') {
    const all = ctx.g.nodes.filter((x) => x.kind === 'kid' && x.kid!.run === k.run && x.kid!.kind !== 'more')
    return (
      <>
        <Head kind="More it started" head={`${k.more} more, not drawn`} close={close} />
        <Block name="Pick its agent to see them all" className="mt-2">
          {row && (
            <Pick id={`a:${row.key}`} ctx={ctx}>
              <Ring row={row} size="size-2" />
              <span className="truncate">
                {row.ref} {row.title}
              </span>
            </Pick>
          )}
          <p className="mt-2 px-2 text-meta text-fg-4">
            {all.length} of them are drawn in the graph; the inspector of the agent lists its terminals.
          </p>
        </Block>
      </>
    )
  }
  return (
    <>
      <Head
        kind={
          <>
            <Icon aria-hidden className="size-3.5" />
            {KID_WORD[k.kind]}
            {state}
          </>
        }
        head={
          <span className={k.kind === 'agent' || k.kind === 'watch' ? '' : 'font-mono text-small'}>
            {w ? (w.run ?? w.check) : (k.task?.cmd ?? k.label)}
          </span>
        }
        close={close}
      />
      <Block name="What it is" className="mt-1">
        {agent}
        {k.task && (
          <Fact k="Since">
            {ago(k.task.at, now)}
            {k.task.endedAt ? `, ended ${ago(k.task.endedAt, now)}` : ''}
          </Fact>
        )}
        {k.task && <Fact k="Uses">{!tasks ? '…' : t?.alive ? `${t.cpu}% CPU · ${t.mb} MB` : 'nothing now'}</Fact>}
        {w && (
          <>
            {w.run ? <Fact k="On">{w.on ?? 'this machine'}</Fact> : <Fact k="Checks">{w.check}</Fact>}
            <Fact k="Then">{w.then}</Fact>
            <Fact k="Gives up">{leftWords(w, now)}</Fact>
            {w.at && <Fact k="Since">{ago(w.at, now)}</Fact>}
            {w.error && (
              <Fact k="Failed">
                <span className="text-fail-text">{w.error}</span>
              </Fact>
            )}
          </>
        )}
      </Block>
      {k.kind === 'watch' && (
        <p className="shrink-0 px-5 pt-2 text-meta text-fg-4">
          A watch ends on its own: when its check holds, its agent is woken; when its time is up, it stops.
        </p>
      )}
      {k.kind === 'agent' && (
        <Block name="Its commands" className="mt-1">
          <ul className="space-y-px">
            {ctx.g.nodes
              .filter(
                (x) =>
                  x.kind === 'kid' &&
                  x.kid!.task?.parent &&
                  x.kid!.task.parent === k.task?.task &&
                  x.kid!.run === k.run,
              )
              .map((x) => (
                <li key={x.id}>
                  <KidRow n={x} ctx={ctx} />
                </li>
              ))}
          </ul>
          {!ctx.g.nodes.some(
            (x) => x.kid?.task?.parent && x.kid.task.parent === k.task?.task && x.kid.run === k.run,
          ) && <p className="text-small text-fg-4">None running</p>}
        </Block>
      )}
      {k.task && (
        <div data-stop className="flex h-11 shrink-0 items-end px-5">
          {!tasks && (
            <Button variant="quiet" size="sm" icon={Square} disabled>
              {k.kind === 'agent' ? 'Stop the helper' : 'Stop the command'}
            </Button>
          )}
          {row && t && t.alive && (
            <StopBtn
              base={baseOf(row.run)}
              body={{ task: t.id }}
              what={k.kind === 'agent' ? 'the helper' : 'the command'}
              toast={ctx.toast}
              k={t.id}
              label={k.kind === 'agent' ? 'Stop the helper' : 'Stop the command'}
              labelArmed="Confirm stop"
              icon={Square}
              className="btn-quiet btn-sm btn-danger inline-flex items-center gap-1.5"
            >
              {k.kind === 'agent' ? 'Stop the helper' : 'Stop the command'}
            </StopBtn>
          )}
        </div>
      )}
      {k.kind !== 'agent' && k.kind !== 'watch' && (
        <section aria-label="Terminal" className="mt-3 flex min-h-0 flex-1 flex-col px-5 pb-4">
          {t ? (
            <div className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
              <TermBlock
                cmd={t.cmd}
                live={t.alive}
                preClass="h-80 overflow-auto"
                meta={t.alive ? `${t.cpu}% · ${t.mb} MB` : t.endedAt ? `ended ${ago(t.endedAt)}` : 'ended'}
                text={t.tail ?? (t.output ? '' : "its output isn't written anywhere Concierge can read")}
              />
            </div>
          ) : w ? (
            <div className="overflow-hidden rounded-ctl border border-term-line bg-term-bg">
              <TermBlock
                cmd={w.run ?? ''}
                live={k.live}
                meta={`job${w.on ? ` on ${w.on}` : ''}`}
                preClass="h-80 overflow-auto"
                text={
                  w.error
                    ? `couldn't start: ${w.error}`
                    : w.log
                      ? tail
                      : "its output isn't written anywhere Concierge can read"
                }
              />
            </div>
          ) : (
            <div
              className={`overflow-hidden rounded-ctl border border-term-line bg-term-bg ${tasks ? '' : 'invisible'}`}
            >
              <TermBlock
                cmd={k.task?.cmd ?? k.label}
                live={k.live}
                meta=""
                preClass="h-80 overflow-auto"
                text={tasks ? '' : undefined}
              />
            </div>
          )}
        </section>
      )}
    </>
  )
}

// ---- a worktree, a machine, a band ------------------------------------------------------------------------------------
function SlotPane({ x, ctx, close }: { x: Held; ctx: Ctx; close?: ReactNode }) {
  const holder =
    ctx.rows.find((r) => r.key === x.run) ??
    (x.pr && x.busy ? ctx.rows.find((r) => r.run.kind === 'pr' && r.run.id === x.pr) : undefined)
  return (
    <>
      <Head
        kind={
          <>
            <span aria-hidden className={`size-2.5 rounded-chip ${x.busy ? 'bg-run' : 'border border-fg-3'}`} />
            Worktree{x.adhoc ? ', made by its agent' : ''}
            <Badge tone={x.busy ? 'run' : 'idle'} size="micro">
              {x.busy ? 'in use' : 'free'}
            </Badge>
          </>
        }
        head={<span className="font-mono">{slotName(x)}</span>}
        close={close}
      />
      <Block name="Where" className="mt-1">
        <Fact k="Machine">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => ctx.onPick(`m:${x.machine}`)}
            className="-my-1 -ml-2 max-w-full font-normal"
          >
            <span className="truncate">{x.machine}</span>
          </Button>
        </Fact>
        <Fact k="Path" mono>
          {x.path}
        </Fact>
        <Fact k="Repository" mono>
          {x.repo}
        </Fact>
        {(x.ref ?? x.head) && (
          <Fact k="Branch" mono>
            {(x.ref ?? x.head)!.replace(/^origin\//, '')}
          </Fact>
        )}
        {x.since && <Fact k={x.busy ? 'Since' : 'Last used'}>{ago(x.since, ctx.now)}</Fact>}
      </Block>
      <Block name="Held by" className="mt-2">
        {holder ? (
          <Pick id={`a:${holder.key}`} ctx={ctx}>
            <Ring row={holder} size="size-2" />
            <span className="font-mono text-meta text-fg-3">{holder.ref}</span>
            <span className="truncate">{holder.title}</span>
          </Pick>
        ) : (
          <p className="text-small text-fg-3">
            {x.busy ? `In use${x.who ? ` by ${x.who}` : ''}, by nothing listed here` : 'Nobody: it is free'}
          </p>
        )}
      </Block>
    </>
  )
}
function MachinePane({ name, ctx, close }: { name: string; ctx: Ctx; close?: ReactNode }) {
  const m = ctx.g.byId.get(`m:${name}`)?.machine
  const host = ctx.hosts.find((h) => h.name === name)
  const mine = ctx.slots
    .filter((x) => x.machine === name)
    .sort((a, b) => Number(!!a.adhoc) - Number(!!b.adhoc) || a.repo.localeCompare(b.repo) || a.slot - b.slot)
  if (!m) return <Head kind="Machine" head={name} close={close} />
  return (
    <>
      <Head
        kind={
          <>
            Machine
            <Badge tone={m.up ? 'ok' : 'fail'} size="micro" dot>
              {m.up ? 'Up' : 'Down'}
            </Badge>
          </>
        }
        head={<span className="break-all">{name}</span>}
        close={close}
      />
      <Block name="Jobs" className="mt-1">
        <div className="flex min-h-8 items-center gap-3 text-small">
          {m.jobs ? (
            <span className="flex flex-1 items-center gap-2 text-fg-2">
              <Check aria-hidden className="size-3.5 text-ok-text" />
              Jobs run here
            </span>
          ) : (
            <>
              <span className="flex-1 text-fg-3">Jobs run on {ctx.jobsOn ?? 'another machine'}</span>
              {host && (
                <Button
                  variant="quiet"
                  size="sm"
                  icon={Briefcase}
                  disabled={!host.up}
                  tip={host.up ? 'Concierge starts the next jobs on this machine' : 'It does not answer'}
                  onClick={() => ctx.onJobsOn(host)}
                >
                  Run jobs here
                </Button>
              )}
            </>
          )}
        </div>
      </Block>
      <Block name={`Worktrees · ${m.inUse} of ${m.total} in use`} className="mt-2">
        <ul className="space-y-px">
          {mine.map((x) => {
            const holder = ctx.rows.find((r) => r.key === x.run)
            return (
              <li key={x.path}>
                <Pick
                  id={`s:${x.path}`}
                  ctx={ctx}
                  right={
                    <span className="shrink-0 text-meta text-fg-4">
                      {holder ? holder.ref : x.busy ? 'in use' : x.since ? `free · ${ago(x.since, ctx.now)}` : 'free'}
                    </span>
                  }
                >
                  <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-chip ${x.busy ? 'bg-run' : 'border border-fg-3'}`}
                  />
                  <span className="truncate font-mono text-meta">{slotName(x)}</span>
                </Pick>
              </li>
            )
          })}
          {!mine.length && <li className="text-small text-fg-4">No worktree on it yet</li>}
        </ul>
      </Block>
    </>
  )
}
function ListPane({ n, ctx, close }: { n: GNode; ctx: Ctx; close?: ReactNode }) {
  const list =
    n.kind === 'finished'
      ? n.rows!
      : ctx.g.edges
          .filter((e) => e.from === n.id)
          .map((e) => ctx.g.byId.get(e.to)!)
          .filter((x) => x?.row)
          .map((x) => x.row!)
  const title =
    n.kind === 'finished'
      ? `${list.length} finished`
      : n.kind === 'queue'
        ? `${list.length} queued`
        : `${list.length} without a worktree`
  return (
    <>
      <Head
        kind={n.kind === 'finished' ? 'Finished' : n.kind === 'queue' ? 'Queue' : 'No worktree'}
        head={title}
        close={close}
      />
      <Block
        name={
          n.kind === 'queue'
            ? 'Waiting for a worktree'
            : n.kind === 'finished'
              ? 'Ended a while ago'
              : 'Waiting or watching'
        }
        className="mt-1"
      >
        <ul className="space-y-px">
          {list.map((r) => (
            <li key={r.key}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => ctx.onPick(`a:${r.key}`)}
                className="w-full justify-start! gap-2 px-2! font-normal"
              >
                <Ring row={r} size="size-2" />
                <span className="shrink-0 font-mono text-meta text-fg-3">{r.ref}</span>
                <span className="min-w-0 flex-1 truncate text-left">{r.title}</span>
                <span className="shrink-0 text-meta tabular-nums text-fg-4">{elapsed(r.run.since, ctx.now)}</span>
              </Button>
            </li>
          ))}
        </ul>
      </Block>
    </>
  )
}
