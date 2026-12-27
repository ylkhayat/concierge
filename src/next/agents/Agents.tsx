// Agents: every agent at work, as a list first. One row per run (what it works on, its ref, what it does now, where it
// runs, for how long, its cost in Advanced), grouped by state; a pick opens the inspector beside the list
// (Inspector.tsx: its terminals, steps and every control). The machines are said once, quietly: a strip over the list,
// or (ultra) a pane of their own (Machines.tsx). The graph (graph.ts lays it out, Graph.tsx draws it) is the other view
// of the same runs, a toggle in the header. The page never scrolls: the list does, inside itself. The words and the
// order of the runs are agentRows.ts's.
import { ArrowUpRight, Bot, Check, List, Network, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, param, setParam, useNow } from '../../lib.ts'
import { useAct } from '../../act.ts'
import { useApi, useLive } from '../../query.ts'
import { useBasic } from '../../level.ts'
import { baseOf, type Task } from '../../components/Running.tsx'
import { atLeast, useBand } from '../../design/bands.ts'
import { Button, IconButton } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty, ErrorState } from '../../design/Empty.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { SearchField } from '../../design/SearchField.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { Slot } from '../../design/Slot.tsx'
import type { Tone } from '../../design/tone.ts'
import { Bar, Page } from '../kit/Page.tsx'
import { PageHead, useRowKeys } from '../kit/PageHead.tsx'
import { Panes, PaneScroll } from '../kit/Panes.tsx'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { Earlier } from './Earlier.tsx'
import { useInbox } from '../inbox/useInbox.ts'
import { DOCK_ROOM } from '../dock/place.ts' // (the air at the page's foot: the graph is laid out above it)
import { useDockVerbs, type Subject } from '../dock/verbs.ts'
import {
  arrange,
  elapsed,
  heldBy,
  hintOf,
  keepVanished,
  machinesOf,
  placeOf,
  rowsOf,
  sectionsOf,
  SECTIONS,
  type AgentRow,
  type Held,
  type Host,
  type Run,
  type SectionId,
} from './agentRows.ts'
import { holdKids, layout, lineage, step, STRIP_UNDER, type Dir, type GNode, type Kid } from './graph.ts'
import { GraphView, Ring, type Proc } from './Graph.tsx'
import { Inspector, type Ctx } from './Inspector.tsx'
import { PastPane } from './PastPane.tsx'
import type { Past } from '../../../server/agentHistory.ts'
import { MachinesPane, MachineStrip } from './Machines.tsx'
import './agents.css'

type Data = { runs: Run[]; slots: Held[]; jobs?: { on: string; hosts: Host[] } }
type Toast = (m: string, tone?: 'ok' | 'error') => void
type View = 'list' | 'graph'
const READ_MS = 4000 // how long the Inbox's word is waited for before the agents are drawn without it
const VIEW_KEY = 'agents.view'
const DENSE = { comfortable: 0, compact: 1, dots: 2 } as const // how much a density folds: less is roomier
const KEYS: Record<string, Dir> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  h: 'left',
  l: 'right',
  k: 'up',
  j: 'down',
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
}
const modal = () => !!document.querySelector('dialog[open], :popover-open')
const canOpen = (r: AgentRow) =>
  r.run.kind === 'pr' || r.run.kind === 'plan' || (r.run.kind === 'exec' && r.ref !== 'stack' && r.ref !== 'run')
const storedView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'graph' ? 'graph' : 'list'
  } catch {
    return 'list'
  }
}

/** The size of a box, read from the box itself: the canvas the graph is laid out to fill (none while it is not drawn). */
function useBoxSize(el: HTMLElement | null) {
  const [s, setS] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!el) return
    const f = () =>
      setS((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }))
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return s
}

export function Agents({
  selected,
  onSelect,
  onOpenPr,
  onOpenTicket,
  onOpenPlan,
  onReplay,
  onWork,
  toast,
}: {
  selected?: string
  onSelect: (key?: string) => void
  onOpenPr: (id: string) => void
  onOpenTicket: (id: string) => void
  onOpenPlan: (id: string) => void
  /** a guide's kept answer: its repository's Codebase map opens and its tour is walked again */
  onReplay: (repo: string, q: string, kept: string) => void
  onWork: () => void
  toast: Toast
}) {
  const q = useApi<Data>('/running'),
    d = q.data
  useLive(['/running'], () => q.refetch(), 10_000) // read again every 10s, and when the stream says a run changed: data stays on screen, so nothing flickers
  const inbox = useInbox(),
    now = useNow(15_000),
    basic = useBasic()
  const root = useRef<HTMLDivElement>(null),
    listBox = useRef<HTMLDivElement>(null),
    filterBox = useRef<HTMLInputElement>(null)
  const [canvasEl, setCanvasEl] = useState<HTMLDivElement | null>(null)
  const band = useBand(root) ?? 'wide'
  const size = useBoxSize(canvasEl)
  const [view, setViewState] = useState<View>(storedView)
  const setView = (v: View) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* private mode: the choice lasts the visit */
    }
  }
  const graph = view === 'graph'
  const [find, setFind] = useState('')
  // the Inbox's word on each run (a question, a failed run) is waited for, a moment: a row never turns from "Working" to "Needs you" a beat after it was drawn
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), READ_MS)
    return () => clearTimeout(t)
  }, [])
  const ready = !!d && (!!inbox || waited)

  // the runs as drawn: one that left the data stays where it was for a minute, and so does a command that ended
  const drawn = useRef<AgentRow[]>([]),
    kidsBefore = useRef(new Map<string, Kid[]>())
  const rows = useMemo(() => {
    if (!d || !ready) return undefined
    const t = Date.now(),
      held = holdKids(d.runs, kidsBefore.current, t)
    kidsBefore.current = held.kept
    const live = rowsOf(
      held.runs,
      d.slots,
      inbox?.map((i) => ({ key: i.key, rank: i.rank, why: i.why })),
    ).map((r) => ({ ...r, slotPath: heldBy(r.run, d.slots)?.path }))
    const out = arrange(keepVanished(live, drawn.current, t))
    drawn.current = out
    return out
  }, [d, inbox, ready, now])
  const slots = useMemo(() => d?.slots ?? [], [d]),
    hosts = useMemo(() => d?.jobs?.hosts ?? [], [d])
  const machines = useMemo(
    () => (d ? machinesOf(slots, hosts, d.jobs?.on, d.runs, now) : undefined),
    [d, slots, hosts, now],
  )
  // ultra-wide: the graph is laid out in a smaller pane and drawn larger, so its boxes and words fill the room (at most
  // 1.4x), but only while that keeps its roomiest boxes: a larger drawing in dots is worse than a plain one in full cards
  const { g, scale, inset } = useMemo(() => {
    if (!rows) return { g: undefined, scale: 1, inset: 0 }
    // in the list's view, laid out once at a roomy size, only for what the inspector reads from it (what each run
    // started, the worktrees, the machines): nothing folded, nothing drawn
    if (!graph)
      return {
        g: layout({ rows, slots, hosts, jobsOn: d?.jobs?.on, now, w: 1600, h: 100_000, strip: false }),
        scale: 1,
        inset: 0,
      }
    if (!(size.w > 0 && size.h > 0)) return { g: undefined, scale: 1, inset: 0 }
    const at = (sc: number) => {
      // the strip's boxes start where the heading's words do (the page's 24px edge, 16px when narrow): its own 12px pad plus an inset
      const strip = size.w / sc < STRIP_UNDER,
        inset = strip ? (size.w < 700 ? 4 : 12) : 0
      const g = layout({
        rows,
        slots,
        hosts,
        jobsOn: d?.jobs?.on,
        now,
        w: size.w / sc - inset * 2,
        h: (size.h - DOCK_ROOM) / sc,
        strip,
      })
      return { g, scale: sc, inset }
    }
    const big = size.w >= 1700 ? Math.min(1.4, size.w / 1500) : 1
    const first = at(big)
    if (big === 1 || first.g.density === 'comfortable') return first
    const plain = at(1)
    return DENSE[plain.g.density] < DENSE[first.g.density] ? plain : first
  }, [graph, rows, slots, hosts, d?.jobs?.on, size, now])

  // what is picked: an agent is the route's (a link to it works); anything else is the view's own
  const [pick, setPick] = useState<string>()
  // (a past agent, from Earlier: it has the inspector while it is picked; picking anything else lets it go)
  // (kept in the address, `earlier`: a link to it opens it, and a reload keeps it)
  const [pastKey, setPastKey] = useState(() => param('earlier'))
  const history = useApi<Past[]>('/agents/history')
  const past = pastKey ? history.data?.find((p) => p.key === pastKey) : undefined
  const setPast = (p?: Past) => {
    setPastKey(p?.key)
    setParam('earlier', p?.key)
  }
  const sel = past ? undefined : selected ? `a:${selected}` : pick
  const choose = (id?: string) => {
    setPast(undefined)
    if (id?.startsWith('a:')) {
      setPick(undefined)
      if (id.slice(2) !== selected) onSelect(id.slice(2))
    } else {
      setPick(id)
      if (selected) onSelect(undefined)
    }
  }
  const [hover, setHover] = useState<string>()
  const [light, setLight] = useState<{ ids?: Set<string>; pin?: boolean }>()
  const [cursor, setCursor] = useState<string>()
  // a state chip filters the list to that state (in the graph: lights what is in it); picked again, it lets go
  const [pinned, setPinned] = useState<SectionId>()
  const idsOf = (sec: SectionId) =>
    new Set(
      g?.nodes.filter((n) => n.row?.section === sec || (sec === 'finished' && n.kind === 'finished')).map((n) => n.id),
    )
  const lit = useMemo(() => {
    if (!g || !graph) return undefined
    if (hover && g.byId.has(hover)) return lineage(g, hover)
    if (light?.ids) return light.ids
    return sel && g.byId.has(sel) ? lineage(g, sel) : undefined
  }, [g, graph, hover, light, sel])
  const words = find.trim().toLowerCase().replace(/^#/, '')
  const match = words ? (n: GNode) => n.text.includes(words) : undefined

  // cpu and memory of a command, for the tag a resting pointer shows: its run's background, read when pointed at
  const [procs, setProcs] = useState<Record<string, Task[]>>({})
  useEffect(() => {
    const k = hover ? g?.byId.get(hover)?.kid : undefined,
      row = k && rows?.find((r) => r.key === k.run)
    if (!k?.task || k.ended || !row) return
    void api(`${baseOf(row.run)}/background`).then(
      (v: { tasks: Task[] }) => setProcs((p) => ({ ...p, [row.key]: v.tasks })),
      () => {},
    )
  }, [hover]) // eslint-disable-line react-hooks/exhaustive-deps
  const procOf = (n: GNode): Proc | undefined => {
    const t = n.kid?.task && procs[n.kid.run]?.find((x) => x.id === n.kid!.task!.id)
    return t ? { cpu: t.cpu, mb: t.mb, alive: t.alive } : undefined
  }

  const open = (r: AgentRow) =>
    r.run.kind === 'plan'
      ? onOpenPlan(r.run.id)
      : r.run.kind === 'pr'
        ? onOpenPr(r.run.id)
        : r.run.kind === 'exec' && r.ref !== 'stack' && r.ref !== 'run'
          ? onOpenTicket(r.run.id)
          : undefined
  const selRow = sel?.startsWith('a:') ? rows?.find((r) => r.key === sel.slice(2)) : undefined
  // the box talks to the agent picked here, by what it works on (a pull request, a ticket, a stack); Esc or General lets go
  const subject: Subject | undefined = !selRow
    ? undefined
    : selRow.run.kind === 'pr'
      ? { kind: 'pr', id: selRow.run.id, label: `PR ${selRow.ref}` }
      : selRow.ref === 'stack'
        ? { kind: 'stack', id: selRow.run.id, label: 'Stack' }
        : selRow.ref !== 'run' && selRow.run.kind === 'exec' // (a planner is talked to on its plan's page)
          ? { kind: 'ticket', id: selRow.run.id, label: selRow.ref }
          : undefined
  useDockVerbs({ dest: 'agents', subject, clear: () => choose(undefined) })
  const focusNode = (id: string) => {
    setCursor(id)
    document.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus()
  }

  useRowKeys(listBox, undefined, !graph) // j / k walk the list's rows
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e) || modal()) return
      const dir = graph && g ? KEYS[e.key] : undefined
      if (dir && g) {
        e.preventDefault()
        const at = cursor && g.byId.has(cursor) ? cursor : sel && g.byId.has(sel) ? sel : undefined
        const to = step(g, at, dir)
        if (to) focusNode(to)
        return
      }
      if (
        graph &&
        e.key === 'Enter' &&
        cursor &&
        !(document.activeElement as HTMLElement | null)?.closest('[data-node], button, a')
      ) {
        e.preventDefault()
        choose(cursor)
      } else if (e.key === 'Escape') {
        if (sel || past || light?.pin) {
          e.preventDefault()
          choose(undefined)
          setLight(undefined)
        }
      } else if (e.key === 'o' && selRow) {
        e.preventDefault()
        open(selRow)
      } else if (e.key === 'x' && sel) {
        const b = document.querySelector<HTMLElement>('[data-inspector] [data-stop] button')
        if (b) {
          e.preventDefault()
          b.click()
        }
      } else if (e.key === '/') {
        e.preventDefault()
        filterBox.current?.focus()
      }
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })

  const jobsOn = useAct(
    (h: Host) =>
      api('/settings', { jobMachine: h.here ? '' : h.name }).then(() => {
        toast(`Jobs run on ${h.name} from now on`)
        void q.refetch()
      }),
    { onError: (e) => toast(e.message, 'error') },
  )
  const more: MenuItem[] =
    d?.jobs && d.jobs.hosts.length > 1
      ? [
          { heading: `Jobs run on: ${d.jobs.on}` },
          ...d.jobs.hosts.map((h): MenuItem => ({
            id: `jobs:${h.name}`,
            label: h.name,
            icon: d.jobs!.on === h.name ? Check : undefined,
            disabled: !h.up && d.jobs!.on !== h.name,
            hint: h.up ? undefined : 'Does not answer',
            onSelect: () => {
              if (d.jobs!.on !== h.name) void jobsOn.run(h)
            },
          })),
        ]
      : d?.jobs
        ? [
            {
              id: 'jobs',
              label: `Jobs run on: ${d.jobs.on}`,
              disabled: true,
              hint: 'The only machine',
              onSelect: () => {},
            },
          ]
        : []
  const keys: [string, string][] = graph
    ? [
        ['← / → / ↑ / ↓', 'move along the graph'],
        ['Enter', 'select'],
        ['o', 'open its pull request or ticket'],
        ['x', 'stop the selection (press twice)'],
        ['/', 'filter'],
        ['Esc', 'clear the selection'],
      ]
    : [
        ['j / k', 'move along the list'],
        ['Enter', 'open it here'],
        ['o', 'open its pull request or ticket'],
        ['x', 'stop it (press twice)'],
        ['/', 'filter'],
        ['Esc', 'close it'],
      ]

  const ctx: Ctx | undefined =
    g && rows
      ? {
          g,
          rows,
          slots,
          hosts,
          jobsOn: d?.jobs?.on,
          now,
          toast,
          onPick: (id) => {
            choose(id)
            if (id) setCursor(id)
          },
          onOpen: open,
          onLight: (ids, pin) => setLight(ids ? { ids, pin } : undefined),
          onJobsOn: (h) => void jobsOn.run(h),
        }
      : undefined
  // a pick the data no longer has (an agent that left a while ago, a worktree gone): nothing is open
  const shown = !!sel && !!ctx && (g!.byId.has(sel) || (sel.startsWith('a:') && !!selRow))
  const live = rows?.filter((r) => !r.vanishedAt) ?? []
  const nFail = live.filter((r) => r.mark === 'failed').length,
    nAsks = live.filter((r) => r.mark === 'asks').length
  const jobsDown = machines?.find((m) => m.jobs && !m.up)
  // said only when something is wrong: the rows and the machines say the rest
  const status: { tone: Tone; label: string } | undefined =
    nFail || nAsks
      ? { tone: nFail ? 'fail' : 'wait', label: nFail ? `${nFail} failed` : `${nAsks} asks you` }
      : jobsDown
        ? { tone: 'wait', label: `${jobsDown.name.split('.')[0]} is down: jobs can't run` }
        : undefined
  // Waiting is a hollow ring, as in the rows: it does not share Working's dot
  const DOT: Record<SectionId, Tone | undefined> = {
    needs: 'wait',
    working: 'run',
    queued: 'idle',
    waiting: undefined,
    finished: 'ok',
  }

  // where each part stands, by the page's width: the inspector is a pane from mid (a sheet under it); the machines
  // are a pane of their own at ultra, a strip over the list below it; the graph draws its machines itself
  const pastPane = (close?: ReactNode) =>
    past && (
      <PastPane
        key={past.key}
        p={past}
        runs={(history.data ?? []).filter((r) => r.kind !== 'guide' && r.kind === past.kind && r.id === past.id)}
        onPick={setPast}
        now={now}
        basic={basic}
        close={close}
        onGo={() =>
          past.kind === 'pr'
            ? onOpenPr(past.id)
            : past.kind === 'ticket'
              ? onOpenTicket(past.id)
              : onReplay(past.repo ?? '', past.title, past.id)
        }
      />
    )
  const sheet = band === 'narrow' && (shown || !!past)
  const machinesPane = !graph && atLeast(band, 'ultra')
  const inspector = sheet ? undefined : past ? pastPane() : shown ? <Inspector sel={sel} ctx={ctx!} /> : undefined

  const body = graph ? (
    <div
      ref={setCanvasEl}
      data-canvas
      data-density={g?.density}
      data-scrolls={g && g.used > g.h ? '' : undefined}
      className="ground relative h-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
      onClick={() => choose(undefined)}
    >
      {!d && q.isError ? (
        <div role="alert" className="absolute inset-x-0 top-0 px-page-pad pt-4">
          <ErrorState
            quiet
            align="start"
            {...{ title: 'Concierge could not read the agents' }}
            retry={() => void q.refetch()}
          />
        </div>
      ) : !g ? (
        <div aria-busy="true" aria-label="Reading the agents" className="absolute inset-0 pt-2">
          <SkeletonRows rows={8} />
        </div>
      ) : (
        <div className="h-full" style={{ zoom: scale > 1 ? scale : undefined, paddingInline: inset || undefined }}>
          <GraphView
            g={g}
            now={now}
            lit={lit}
            match={match}
            sel={sel}
            cursor={cursor}
            onHover={setHover}
            onPick={(id) => {
              setCursor(id)
              choose(id === sel ? undefined : id)
            }}
            onCursor={setCursor}
            procOf={procOf}
          />
          {g.idle && g.empty && (
            <div
              style={{
                transform: `translate(${g.empty.x + g.ox}px, ${g.empty.y}px)`,
                width: g.empty.w,
                height: g.empty.h,
              }}
              className="absolute left-0 top-0"
            >
              <Empty
                icon={Bot}
                {...{ title: 'Nothing is running' }}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation()
                      onWork()
                    }}
                  >
                    See all work
                  </Button>
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  ) : (
    <div ref={listBox} className="stage flex min-h-0 flex-1 flex-col">
      {!machinesPane && (
        <MachineStrip machines={machines} sel={sel} onPick={(id) => choose(id === sel ? undefined : id)} />
      )}
      <PaneScroll dock className="ag-list">
        {/* (the pane holds the place: only the state shown takes room) */}
        <Slot
          hold={false}
          state={rows ? 'ready' : !d && q.isError ? 'failed' : 'loading'}
          rows={8}
          label
          failed={
            <ErrorState
              quiet
              align="start"
              {...{ title: 'Concierge could not read the agents' }}
              retry={() => void q.refetch()}
            />
          }
        >
          <AgentList
            rows={rows ?? []}
            sel={sel}
            now={now}
            basic={basic}
            pinned={pinned}
            words={words}
            onPick={(id) => choose(id === sel ? undefined : id)}
            onOpen={open}
            onWork={onWork}
            onClear={() => {
              setFind('')
              setPinned(undefined)
            }}
          />
          {!pinned && (
            <Earlier
              now={now}
              basic={basic}
              words={words}
              current={past?.key}
              onPick={(p) => {
                if (selected) onSelect(undefined)
                setPick(undefined)
                setPast(past?.key === p.key ? undefined : p)
              }}
              onReplay={onReplay}
            />
          )}
        </Slot>
      </PaneScroll>
    </div>
  )

  // the filters: in the heading where it has the room (nothing under it moves as agents start and stop), else in a bar
  // of their own, which the field fills while no agent is there to filter by its state
  const roomy = atLeast(band, 'wide')
  const counted = SECTIONS.map((x) => ({ ...x, k: live.filter((r) => r.section === x.id).length })).filter((x) => x.k)
  const states = counted.length > 0 && (
    <span
      role="group"
      aria-label="Filter by state"
      className={`ag-states flex min-w-0 items-center gap-1 ${roomy ? '' : '-ml-2 flex-1'}`}
    >
      {counted.map((x) => (
        <Chip
          key={x.id}
          size="md"
          look={pinned === x.id ? 'soft' : 'ghost'}
          dot={DOT[x.id]}
          aria-pressed={pinned === x.id}
          onPointerEnter={() => graph && setLight({ ids: idsOf(x.id) })}
          onPointerLeave={() => graph && setLight(pinned ? { ids: idsOf(pinned), pin: true } : undefined)}
          onClick={() => {
            const next = pinned === x.id ? undefined : x.id
            setPinned(next)
            setLight(next && graph ? { ids: idsOf(next), pin: true } : undefined)
          }}
        >
          {x.id === 'waiting' && <Dot tone="run" hollow className="mr-1.5 inline-block" />}
          {x.label} <span className="nums text-fg-3">{x.k}</span>
        </Chip>
      ))}
    </span>
  )
  const field = (
    <SearchField
      ref={filterBox}
      value={find}
      onChange={setFind}
      label={graph ? 'Filter the graph' : 'Filter the agents'}
      placeholder="Filter  /"
      data-filter
      className={roomy || states ? 'shrink-0' : 'flex-1'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !find) filterBox.current?.blur()
      }}
    />
  )

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col overflow-hidden" aria-label="Agents" role="region">
      <Page
        label="Agents"
        head={
          <PageHead
            name="Agents"
            status={status}
            tools={
              <>
                {roomy && states}
                {roomy && field}
                <Segmented
                  size="sm"
                  label="View"
                  value={view}
                  onChange={(v) => {
                    setView(v)
                    setLight(undefined)
                  }}
                  options={[
                    { id: 'list', label: 'List', icon: List },
                    { id: 'graph', label: 'Graph', icon: Network },
                  ]}
                />
              </>
            }
            more={more}
            moreLabel="Where jobs run"
            help={{ what: <Legend graph={graph} />, keys }}
          />
        }
        bar={
          !roomy && (
            <Bar>
              {states}
              {field}
            </Bar>
          )
        }
      >
        <div className="relative flex min-h-0 flex-1">
          <Panes
            className="ag-panes"
            side={
              inspector && (
                <div data-inspector className="flex min-h-0 flex-1 flex-col" aria-label="Inspector">
                  {inspector}
                </div>
              )
            }
            context={
              machinesPane && machines ? (
                <MachinesPane machines={machines} sel={sel} onPick={(id) => choose(id === sel ? undefined : id)} />
              ) : undefined
            }
          >
            {body}
          </Panes>
          {sheet && (
            <aside
              data-inspector
              aria-label="Inspector"
              // (narrow only: the whole stage, as a page of its own with its Close. At a side pane's width it lay on
              // half of the graph, and the nodes under it could still be pressed by nobody)
              className="absolute inset-0 z-40 bg-overlay"
            >
              {past ? (
                pastPane(<Button variant="ghost" size="sm" icon={X} label="Close" onClick={() => setPast(undefined)} />)
              ) : (
                <Inspector sel={sel} ctx={ctx!} onClose={() => choose(undefined)} />
              )}
            </aside>
          )}
        </div>
      </Page>
    </div>
  )
}

/** The runs as a list: a section per state, a row per run, a side quest one step in under the run it works for. With
 *  nothing at work, one calm line and its one action, and the recent runs under it. */
function AgentList({
  rows,
  sel,
  now,
  basic,
  pinned,
  words,
  onPick,
  onOpen,
  onWork,
  onClear,
}: {
  rows: AgentRow[]
  sel?: string
  now: number
  basic: boolean
  pinned?: SectionId
  words: string
  onPick: (id: string) => void
  onOpen: (r: AgentRow) => void
  onWork: () => void
  onClear: () => void
}) {
  const idle = !rows.some((r) => !r.vanishedAt && r.section !== 'finished')
  const hit = (r: AgentRow) =>
    !words || `${r.ref} ${r.title} ${hintOf(r)} ${placeOf(r)}`.toLowerCase().replace(/#/g, '').includes(words)
  const sections = sectionsOf(rows.filter((r) => (!pinned || r.section === pinned) && hit(r)))
  return (
    <>
      {idle && !pinned && !words && (
        <Empty
          align="start"
          {...{ title: 'Nothing is running' }}
          className="ag-empty"
          action={
            <Button variant="outline" size="sm" onClick={onWork}>
              See all work
            </Button>
          }
        />
      )}
      {!sections.length && (pinned || words) && (
        <Empty
          quiet
          {...{ title: 'Nothing matches' }}
          action={
            <Button variant="ghost" size="sm" onClick={onClear}>
              Clear the filter
            </Button>
          }
        />
      )}
      {sections.map((s) => (
        <section key={s.id} aria-label={s.label}>
          <SectionLabel count={s.count}>{s.label}</SectionLabel>
          {s.rows.map((r) => (
            <ListRow
              key={r.key}
              data-agent={r.key}
              className={`${r.depth ? 'ag-side' : ''} ${r.vanishedAt ? 'g-gone' : ''}`}
              lead={<Ring row={r} size="size-2" />}
              {...{
                title: (
                  <>
                    <span className="mr-2 font-mono text-meta font-normal text-fg-3">{r.ref}</span>
                    {r.title}
                  </>
                ),
              }}
              label={`${r.ref} ${r.title}`}
              hint={hintOf(r)}
              slots={[
                { w: 176, node: <span className="ag-where">{placeOf(r)}</span>, align: 'start', key: 'where' },
                { w: 64, node: elapsed(r.run.since, now), key: 'age' },
                ...(basic
                  ? []
                  : [{ w: 56, node: r.run.costUsd != null ? `$${r.run.costUsd.toFixed(2)}` : '', key: 'cost' }]),
              ]}
              current={sel === `a:${r.key}`}
              onClick={() => onPick(`a:${r.key}`)}
              actions={
                canOpen(r) ? (
                  <IconButton
                    size="sm"
                    icon={ArrowUpRight}
                    label={r.run.kind === 'pr' ? 'Open the pull request' : 'Open the ticket'}
                    onClick={() => onOpen(r)}
                  />
                ) : (
                  <span aria-hidden className="size-6" />
                )
              }
            />
          ))}
        </section>
      ))}
    </>
  )
}

/** What the view shows: behind the heading's "?", not a legend in the pane. */
const Legend = ({ graph }: { graph: boolean }) => (
  <span>
    {graph
      ? 'Every agent at work, where it runs and everything it started, wired together. Point at one to follow it; pick one to control it.'
      : 'Every agent at work, by state. Pick one to see its terminals, its last steps and its controls.'}{' '}
    Dots: amber asks you, blue works, green finished, hollow waits.
  </span>
)
