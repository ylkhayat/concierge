// Agents: mission control as one connected graph. Left to right: the machines and their worktrees, the agent in each
// worktree, and everything each agent started, wired together (graph.ts lays it out to fit the pane, Graph.tsx draws it).
// Beside it, the inspector (Inspector.tsx): the overview, or the picked node with every control it has. The page never
// scrolls. The words and the order of the runs are agentRows.ts's.
import { Check } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, useNow } from '../../lib.ts'
import { useAct } from '../../act.ts'
import { useApi, useLive } from '../../query.ts'
import { baseOf, type Task } from '../../components/Running.tsx'
import { Button } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { ErrorState } from '../../design/Empty.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { SearchField } from '../../design/SearchField.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import type { Tone } from '../../design/tone.ts'
import { Bar, Page } from '../kit/Page.tsx'
import { BESIDE, PageHead, useBoxWidth } from '../kit/PageHead.tsx'
import { useInbox } from '../inbox/useInbox.ts'
import {
  arrange,
  heldBy,
  keepVanished,
  rowsOf,
  SECTIONS,
  type AgentRow,
  type Held,
  type Host,
  type Run,
  type SectionId,
} from './agentRows.ts'
import { holdKids, layout, lineage, step, STRIP_UNDER, type Dir, type GNode, type Kid } from './graph.ts'
import { GraphView, type Proc } from './Graph.tsx'
import { Inspector, type Ctx } from './Inspector.tsx'

type Data = { runs: Run[]; slots: Held[]; jobs?: { on: string; hosts: Host[] } }
type Toast = (m: string, tone?: 'ok' | 'error') => void
const DOCK_ROOM = 116 // the chat box's height and the gap above it: the graph is laid out above it, and scrolls to clear it
const READ_MS = 4000 // how long the Inbox's word is waited for before the agents are drawn without it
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

/** The size of a box, read from the box itself: the canvas the graph is laid out to fill. */
function useBoxSize(box: { current: HTMLElement | null }) {
  const [s, setS] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const f = () =>
      setS((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }))
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [box])
  return s
}

export function Agents({
  selected,
  onSelect,
  onOpenPr,
  onOpenTicket,
  onWork,
  toast,
}: {
  selected?: string
  onSelect: (key?: string) => void
  onOpenPr: (id: string) => void
  onOpenTicket: (id: string) => void
  onWork: () => void
  toast: Toast
}) {
  const q = useApi<Data>('/running'),
    d = q.data
  useLive(['/running'], () => q.refetch(), 10_000) // read again every 10s, and when the stream says a run changed: data stays on screen, so nothing flickers
  const inbox = useInbox(),
    now = useNow(15_000)
  const root = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLDivElement>(null),
    filterBox = useRef<HTMLInputElement>(null)
  const width = useBoxWidth(root),
    docked = width >= BESIDE
  const size = useBoxSize(canvas)
  const [find, setFind] = useState('')
  // the Inbox's word on each run (a question, a failed run) is waited for, a moment: a node never turns from "Working" to "Needs you" a beat after it was drawn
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
  // ultra-wide: the graph is laid out in a smaller pane and drawn larger, so its boxes and words fill the room (at most 1.4x)
  const scale = size.w >= 1700 ? Math.min(1.4, size.w / 1500) : 1
  // the strip's boxes start where the heading's words do (the page's 24px edge, 16px when narrow): its own 12px pad plus an inset
  const strip = size.w / scale < STRIP_UNDER,
    inset = strip ? (size.w < 700 ? 4 : 12) : 0
  const g = useMemo(
    () =>
      rows && size.w > 0 && size.h > 0
        ? layout({
            rows,
            slots,
            hosts,
            jobsOn: d?.jobs?.on,
            now,
            w: size.w / scale - inset * 2,
            h: (size.h - DOCK_ROOM) / scale,
            strip,
          })
        : undefined,
    [rows, slots, hosts, d?.jobs?.on, size, now, scale, strip, inset],
  )

  // what is picked: an agent is the route's (a link to it works); anything else is the view's own
  const [pick, setPick] = useState<string>()
  const sel = selected ? `a:${selected}` : pick
  const choose = (id?: string) => {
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
  // a state chip lights what is in that state (pointed at: for a moment; picked: until it is picked again)
  const [pinned, setPinned] = useState<SectionId>()
  const idsOf = (sec: SectionId) =>
    new Set(
      g?.nodes.filter((n) => n.row?.section === sec || (sec === 'finished' && n.kind === 'finished')).map((n) => n.id),
    )
  const lit = useMemo(() => {
    if (!g) return undefined
    if (hover && g.byId.has(hover)) return lineage(g, hover)
    if (light?.ids) return light.ids
    return sel && g.byId.has(sel) ? lineage(g, sel) : undefined
  }, [g, hover, light, sel])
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
    r.run.kind === 'pr' ? onOpenPr(r.run.id) : r.ref !== 'stack' && r.ref !== 'run' ? onOpenTicket(r.run.id) : undefined
  const selRow = sel?.startsWith('a:') ? rows?.find((r) => r.key === sel.slice(2)) : undefined
  const focusNode = (id: string) => {
    setCursor(id)
    document.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus()
  }

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e) || modal() || !g) return
      const dir = KEYS[e.key]
      if (dir) {
        e.preventDefault()
        const at = cursor && g.byId.has(cursor) ? cursor : sel && g.byId.has(sel) ? sel : undefined
        const to = step(g, at, dir)
        if (to) focusNode(to)
        return
      }
      if (
        e.key === 'Enter' &&
        cursor &&
        !(document.activeElement as HTMLElement | null)?.closest('[data-node], button, a')
      ) {
        e.preventDefault()
        choose(cursor)
      } else if (e.key === 'Escape') {
        if (sel || light?.pin) {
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
  const keys: [string, string][] = [
    ['← / → / ↑ / ↓', 'move along the graph'],
    ['Enter', 'select'],
    ['o', 'open its pull request or ticket'],
    ['x', 'stop the selection (press twice)'],
    ['/', 'filter'],
    ['Esc', 'clear the selection'],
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
  const empty = !!rows && !rows.length
  const sheet = !docked && !!sel && !!ctx
  const live = rows?.filter((r) => !r.vanishedAt) ?? []
  const nFail = live.filter((r) => r.mark === 'failed').length,
    nAsks = live.filter((r) => r.mark === 'asks').length
  // said only when something is wrong: the rail's quiet slot and the chips below say the rest
  const status =
    nFail || nAsks
      ? {
          tone: (nFail ? 'fail' : 'wait') as Tone,
          label: nFail ? `${nFail} failed` : `${nAsks} asks you`,
        }
      : undefined
  // Waiting is a hollow ring, as in the graph: it does not share Working's dot
  const DOT: Record<SectionId, Tone | undefined> = {
    needs: 'wait',
    working: 'run',
    queued: 'idle',
    waiting: undefined,
    finished: 'ok',
  }

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col overflow-hidden" aria-label="Agents" role="region">
      <Page
        label="Agents"
        head={
          <PageHead
            name="Agents"
            status={status}
            more={more}
            moreLabel="Where jobs run"
            help={{ what: <Legend />, keys }}
          />
        }
        bar={
          <Bar
            end={
              <SearchField
                ref={filterBox}
                value={find}
                onChange={setFind}
                label="Filter the graph"
                placeholder="Filter  /"
                data-filter
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !find) filterBox.current?.blur()
                }}
              />
            }
          >
            <span
              role="group"
              aria-label="Filter by state"
              className="-ml-2 flex min-w-0 flex-1 items-center gap-1 overflow-hidden"
            >
              {SECTIONS.map((x) => {
                const k = live.filter((r) => r.section === x.id).length
                if (!k) return null
                return (
                  <Chip
                    key={x.id}
                    size="md"
                    look={pinned === x.id ? 'soft' : 'ghost'}
                    dot={DOT[x.id]}
                    disabled={!k}
                    aria-pressed={pinned === x.id}
                    onPointerEnter={() => k && setLight({ ids: idsOf(x.id) })}
                    onPointerLeave={() => setLight(pinned ? { ids: idsOf(pinned), pin: true } : undefined)}
                    onClick={() => {
                      const next = pinned === x.id ? undefined : x.id
                      setPinned(next)
                      setLight(next ? { ids: idsOf(next), pin: true } : undefined)
                    }}
                  >
                    {x.id === 'waiting' && (
                      <span aria-hidden className="inline-block size-1.5 shrink-0 rounded-full border border-run" />
                    )}
                    {x.label} <span className="nums text-fg-3">{k}</span>
                  </Chip>
                )
              })}
            </span>
          </Bar>
        }
      >
        <div className="relative flex min-h-0 flex-1">
          <div
            ref={canvas}
            data-canvas
            data-density={g?.density}
            data-scrolls={g && g.used > g.h ? '' : undefined}
            className="relative min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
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
              <div aria-busy="true" aria-label="Reading the agents" className="absolute inset-0 px-page-pad pt-4">
                <SkeletonRows rows={8} />
              </div>
            ) : (
              <div
                className="h-full"
                style={{ zoom: scale > 1 ? scale : undefined, paddingInline: inset || undefined }}
              >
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
                {empty && (
                  <div
                    style={{
                      transform: `translate(${g.agentsX + g.ox}px, ${g.strip ? g.bottom + 16 : 20}px)`,
                      width: Math.max(220, g.agentsW),
                    }}
                    className="absolute left-0 top-0 flex flex-col items-start gap-2"
                  >
                    <p className="text-body text-fg-2">Nothing is running</p>
                    <Button
                      variant="quiet"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        onWork()
                      }}
                    >
                      See all work
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          {docked && (
            <aside
              data-inspector
              aria-label="Inspector"
              className="w-side-pane-w shrink-0 border-l border-line @ultra/stage:w-context-w"
            >
              {ctx ? <Inspector sel={sel} ctx={ctx} /> : null}
            </aside>
          )}
          {sheet && (
            <aside
              data-inspector
              aria-label="Inspector"
              className="absolute inset-y-0 right-0 z-40 w-side-pane-w max-w-full border-l border-line bg-overlay shadow-e3"
            >
              <Inspector sel={sel} ctx={ctx!} onClose={() => choose(undefined)} />
            </aside>
          )}
        </div>
      </Page>
    </div>
  )
}

/** What the marks in the graph mean: behind the heading's "?", not a legend in the pane. */
const Legend = () => (
  <span>
    Every agent at work, where it runs and everything it started, wired together. Point at one to follow it; pick one to
    control it. Dots: amber asks you, blue works, green finished, hollow waits.
  </span>
)
