// One plan, open: its header (name, undo, where it stands, create), the board with its bars and the Inspector, and under
// it the chat. The writes are made here (acts.ts, useAct) and handed down; the plan itself is read from the cache the
// live stream keeps fresh.
import { TicketTable } from './TicketTable.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import type { Attach } from '../thread/Vitals.tsx'
import { boardBeside, type Tracks } from './tracks.ts'
import { useRegisterDock } from '../next/dock/register.ts'
import { MODES } from '../next/work/chatModes.ts'
import { PaneStrip } from './strip.tsx'
import { aboutItem, answered, lastOf, nowOf, planKey, saidWith } from './dock.ts'
import { pendingText } from '../../server/planSync.ts'
import { Check, ExternalLink, Flag, Redo2, RefreshCw, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { applyAll } from '../../server/planOps.ts'
import type { Op, Plan } from '../../server/plans.ts'
import { type Compliance } from '../../server/readiness.ts'
import { useAct } from '../act.ts'
import { PlanStream, type ColorBy, type Move } from '../components/PlanStream.tsx'
import { PlanningRules } from '../components/PlanningRules.tsx'
import { inSettings } from '../copy.ts'
import { Btn, Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { Dialog } from '../design/Dialog.tsx'
import { SkeletonBox, SkeletonRows } from '../design/Skeleton.tsx'
import { Empty } from '../design/Empty.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Tip } from '../design/Tip.tsx'
import { api, designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { PageHead } from '../next/kit/PageHead.tsx'
import { StatusLine } from '../next/kit/StatusLine.tsx'
import { Bar, Page } from '../next/kit/Page.tsx'
import { LATER } from '../../server/planOps.ts'
import { BoardSkeleton, PlanBoard } from './PlanBoard.tsx'
import type { MenuItem } from '../design/Menu.tsx'
import { explore } from '../planLook.tsx'
import { planStream } from '../planStream.ts'
import { refresh, remember, useApi } from '../query.ts'
import { useQueued } from './acts.ts'
import { PlanBar, StageBar, stagesOf, verdictOf, type Stage } from './bar.tsx'
import { Chat, type Tab } from './chat.tsx'
import { History, usePaced } from './history.tsx'
import { Inspector } from './inspector.tsx'
import { PrdPanel } from './prd.tsx'
import { Plays, Readiness, RulesBar, withObligations } from './readiness.tsx'
import { ApplyDraft, ScenarioBar, VisionCard } from './scenario.tsx'
import { Chips, DAY, forecast, InlineList, type Level, type Org, type SetPlan, type Toast } from './shared.tsx'
import { useInitiative } from './initiative.tsx'
import { TitleField } from './TitleField.tsx'
import { PlanContext } from './context.tsx'

/** At least xl wide (the conversation's side columns show): read again as the window changes. */
function useWide() {
  const q = '(min-width: 1280px)'
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q),
      f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return on
}

// the conversation's height under the board, as you dragged it (this browser only); none: its default share
const DOCK_KEY = 'concierge:plan-dock'
const savedDock = () => {
  try {
    const v = Number(localStorage.getItem(DOCK_KEY))
    return v > 0 ? v : undefined
  } catch {
    return undefined
  }
}
const keepDock = (v?: number) => {
  try {
    if (v) localStorage.setItem(DOCK_KEY, String(Math.round(v)))
    else localStorage.removeItem(DOCK_KEY)
  } catch {
    /* not kept */
  }
}

/** Press the header's Create button from elsewhere: it takes the focus first, so leaving it disarms it again. */
function pressCreate() {
  const b = document.getElementById('plan-create')
  b?.focus()
  b?.click()
}

/** A plan being read: its header, the lane's bar and rows and the board's ground, still, at the sizes they will have. */
export function PlanSkeleton({ tracks }: { tracks?: Tracks }) {
  if (designNow() === 'next') {
    const beside = !!tracks && boardBeside(tracks)
    return (
      <Page
        label="Loading the plan"
        head={
          <header className="page-head" aria-busy="true">
            <span className="skel-bar h-4 w-48" />
            <span className="skel-bar ml-auto h-5 w-24" />
          </header>
        }
      >
        <div
          className="plan-split"
          style={
            { '--lane-w': `${tracks?.lane ?? 0}px`, '--context-w': `${tracks?.context ?? 0}px` } as React.CSSProperties
          }
        >
          <section className={beside ? 'plan-lane' : 'hidden'}>
            <Bar>
              <span className="skel-bar h-3 w-40" />
            </Bar>
            <SkeletonRows rows={5} size="2" />
          </section>
          <section className="plan-board" data-dock-stage="">
            <Bar>
              <span className="skel-bar h-3 w-56" />
            </Bar>
            <div className="relative min-h-0 flex-1">
              <EmptyBoard busy />
            </div>
          </section>
        </div>
      </Page>
    )
  }
  return (
    <div aria-busy="true" aria-label="Loading the plan" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-4 border-b border-line px-4 py-2.5">
        <SkeletonBox className="h-6 w-48" />
        <SkeletonBox className="ml-auto h-6 w-60" />
        <SkeletonBox className="h-8 w-36" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col gap-3 bg-surface-2/40 px-4 py-3">
          <SkeletonBox className="h-7 w-2/3" />
          <SkeletonBox className="min-h-0 flex-1" delay={90} />
        </div>
        <div className="h-1/3 min-h-65 max-h-115 shrink-0 space-y-3 border-t border-line px-4 py-3">
          <SkeletonBox className="h-6 w-full" />
          <SkeletonBox className="h-16 w-3/4" delay={90} />
        </div>
      </div>
    </div>
  )
}

/** The board's ground with nothing on it yet: still cards at their real size while the planner draws, else one line. */
function EmptyBoard({ busy }: { busy: boolean }) {
  if (busy) return <BoardSkeleton />
  return (
    <div className="pb-ground" aria-label="The plan draws itself here">
      <Empty
        icon={Sparkles}
        {...{ title: 'The plan draws itself here' }}
        hint="Each epic a stream flowing into the goal, its tickets along it."
      />
    </div>
  )
}

export function PlanView({
  id,
  toast,
  tracks,
}: {
  id: string
  toast: Toast
  /** the new design: how the page is laid out at the width it has (tracks.ts): the board beside the conversation's lane, or a segment of it */
  tracks?: Tracks
}) {
  const nx = designNow() === 'next'
  const basic = useBasic()
  const [createOpen, setCreateOpen] = useState(false)
  const [ptab, setPtab] = useState<Tab>() // the lane's open tab, kept here (the dock's panes name them)
  // the answers picked to the planner's questions: the planner's own picks stand until you change them; they go with your words
  const [picks, setPicks] = useState<Record<number, number>>({})
  const beside = !nx || !tracks || boardBeside(tracks)
  const narrow = nx && !beside // no room for the plan beside the conversation: it is a tab of it, per-item controls stay in view
  const path = `/plans/${id}`
  // no timer: the server says over the live stream (live.ts) that a plan was saved (it saves each step of a draft, and as
  // it creates its tickets), and this read is made again then (query.ts staleNow)
  const q = useApi<Plan>(path)
  const p = q.data
  const [selected, setSelected] = useState<string>()
  const skills = useApi<{ name: string }[]>('/skills', { staleTime: 5 * 60_000 })
  const [teamsOn, setTeamsOn] = useState(false)
  const [cfg, setCfg] = useState<'open' | 'skill' | 'team'>()
  const teams = useApi<{ teams: { id: string; key: string; name: string }[] }>(
    teamsOn || cfg || p?.team ? '/plans/teams' : undefined,
    { staleTime: 10 * 60_000 },
  )
  // the writes: each one through useAct (src/act.ts), the new plan put in the cache from its answer. What can come faster than
  // the server answers (a move on the board, a stepper clicked again) is queued so none is lost (acts.ts)
  const fail = (e: Error) => toast(e.message, 'error')
  const concat = (a: Op[], b: Op[]) => [...a, ...b]
  const sendOps = useQueued<Op[]>(id, '/edit', (ops) => ({ ops }), concat, fail)
  const sendTried = useQueued<Op[]>(
    id,
    '/scenario',
    (ops) => ({ ops }),
    (_, next) => next,
    fail,
  )
  const sendMore = useQueued<Op[]>(id, '/scenario/add', (ops) => ({ ops }), concat, fail)
  const orgSet = useRef(false)
  const sendFields = useQueued<Parameters<SetPlan>[0]>(
    id,
    '',
    (v) => v,
    (a, b) => ({ ...a, ...b }),
    fail,
    () => {
      refresh('/plans')
      if (orgSet.current) {
        orgSet.current = false
        refresh(`${path}/checks`)
      }
    },
  )
  const say = useAct((text: string) => api(`${path}/say`, { text }) as Promise<Plan>, {
    apply: (r) => remember(path, r),
  })
  // a quick question (server/plans.ts quickAsk): answered at once, also while the planner works; the chat shows it
  const [asking, setAsking] = useState<string>()
  const quick = useAct((v: { text: string; about?: string }) => api(`${path}/ask`, v) as Promise<Plan>, {
    apply: (r) => {
      remember(path, r)
      setPtab('chat')
    },
    onDone: () => setAsking(undefined),
    onError: () => setAsking(undefined),
  })
  const back = useAct((undo: boolean) => api(`${path}/${undo ? 'undo' : 'redo'}`, {}) as Promise<Plan>, {
    apply: (r) => remember(path, r),
  })
  const syncProject = useAct(() => api(`${path}/sync`, {}) as Promise<Plan>, { apply: (r) => remember(path, r) })
  const addToProject = useAct(() => api(`${path}/github-project`, {}) as Promise<Plan>, {
    apply: (r) => remember(path, r),
  })
  // how much of the plan you see: every stream as one line (overview), its tickets as pebbles (streams), or listed by
  // name (tickets); any single stream opens and closes on its own
  // the default: every ticket listed by name ('all' keeps it so as the draft adds epics)
  // the new design opens a plan on its board (the goal, its streams, the plans around it); the chart is a view away
  const [boardOn, setBoardOn] = useState(() => designNow() === 'next' && localStorage.getItem('plan:view') !== 'chart')
  const [compact, setCompact] = useState(false),
    [open, setOpen] = useState<Set<string> | 'all'>('all'),
    [legend, setLegend] = useState(false),
    [prdOn, setPrdOn] = useState(false)
  const [colorBy, setColorBy] = useState<ColorBy>('epic')
  // the board and the conversation share the height: drag the line between them (double-click: back to the default)
  const [dock, setDock] = useState<number | undefined>(savedDock)
  // wide: the conversation has the agent's notes and what to do beside it (the angles move there from the board)
  const wide = useWide()
  const split = useRef<HTMLDivElement>(null)
  const dragDock = (e: React.PointerEvent) => {
    e.preventDefault()
    const box = split.current?.getBoundingClientRect()
    if (!box) return
    let last = dock
    const move = (m: PointerEvent) => {
      last = Math.round(Math.min(Math.max(box.bottom - m.clientY, 180), box.height - 160))
      setDock(last)
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      keepDock(last)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  // its organization and the compliance profile its plans are checked against (its own, the shared one, or off)
  const checks = useApi<{ org?: string; tracker?: 'linear' | 'github'; repo?: string; profile: Compliance }>(
    `/plans/${id}/checks`,
    { staleTime: 60_000 },
  )
  // where the tickets go: the organization's tracker (orgs.ts); GitHub issues in its repository, or Linear
  const gh = checks.data?.tracker === 'github',
    where = gh ? 'GitHub' : 'Linear'
  const orgsQ = useApi<Org[]>('/orgs', { staleTime: 10 * 60_000 })
  const profile = checks.data?.profile
  // the draft as the board shows it: the planner's changes one at a time as they come in (yours at once), so each is seen
  const [paced, replayFrom] = usePaced(p?.scenario?.ops, p?.id)
  // a link can open it at a level (?detail=overview or tickets)
  const wanted = useRef(new URLSearchParams(location.search).get('detail'))
  // the new design's Tickets level is a table (TicketTable.tsx): it stays a table while its streams fold and open
  const [table, setTable] = useState(false)
  useEffect(() => {
    setPicks({}) // nothing is answered until you pick: words you send are a steer, not its picks said back as yours
  }, [p?.asks])
  useEffect(() => {
    if (!p?.nodes.length || !wanted.current) return
    const l = wanted.current
    wanted.current = null
    if (l === 'overview') {
      setCompact(true)
      setOpen(new Set())
    }
    if (l === 'streams') setOpen(new Set())
    if (l === 'tickets') {
      setOpen('all')
      setTable(true)
    }
  }, [p?.nodes.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // ── the one chat box (the dock, mounted in the shell): bound to this plan while it is shown. What is typed here is the planner's:
  // its draft is this plan's (planKey), the answers picked to its questions go with the words (the box's attachment), and what it
  // is told reaches the planner's `say` (the plan it answers with is put in the cache). Registered before the plan has loaded,
  // so the box does not show the shell's face while it is read ──────────────────────────────────────────────────────────────────
  const dockKey = planKey(id)
  const asksNow = p && !p.busy ? (p.asks ?? []) : []
  const picked = answered(asksNow, picks)
  const attach: Attach | undefined = picked.length
    ? {
        count: picked.length,
        chips: (
          <div
            className="flex flex-wrap gap-1.5"
            aria-label="Your answers: pick another to change it, press one to take it out"
          >
            {asksNow.flatMap((a, i) =>
              picks[i] === undefined || a.options[picks[i]] === undefined
                ? []
                : [
                    <Button
                      key={i}
                      variant="ghost"
                      size="sm"
                      icon={Check}
                      tip={`${a.q} Press to take the answer out`}
                      onClick={() =>
                        setPicks((x) => {
                          const n = { ...x }
                          delete n[i]
                          return n
                        })
                      }
                      className="max-w-full truncate bg-surface-1 shadow-e1"
                    >
                      {a.options[picks[i]]}
                    </Button>,
                  ],
            )}
          </div>
        ),
        words: () => saidWith(asksNow, picks, ''),
        merge: (words) => saidWith(asksNow, picks, words),
        run: async () => undefined,
        done: () => setPicks({}),
      }
    : undefined
  // a box of the plan pressed on the board is what the box talks to (the chip names it): the planner hears which one
  const item = selected ? p?.nodes.find((n) => n.id === selected) : undefined
  const dockBox = (
    <NextSteps
      thread={dockKey}
      replyUrl={`${path}/say`}
      shipTo={(said) => {
        setPtab('chat') // (what was said, and the planner's answer, are in the conversation)
        const text = item ? aboutItem(item, said) : said
        return (api(`${path}/say`, { text }) as Promise<Plan>).then((r) => (remember(path, r), r))
      }}
      sendsTo="The planner"
      attach={attach}
      stepper
      toast={toast}
      placeholder={
        asksNow.length
          ? 'Add to your answers, or tell it something else…'
          : item
            ? `Change “${item.title}”: split it, move it first, add a ticket…`
            : p?.nodes.length
              ? 'Ask for changes: split an epic, add a milestone, move something first…'
              : 'Tell it about the project: the problem, who has it, the deadline…'
      }
    />
  )
  const paneTabs: { id: Tab; label: string }[] = [
    { id: 'chat', label: 'Chat' },
    { id: 'asks', label: 'Questions' },
    { id: 'brief', label: 'Brief' },
    ...(beside ? [] : [{ id: 'plan' as const, label: 'Board' }]),
  ]
  useRegisterDock({
    id: `plans:${id}`,
    key: dockKey,
    mode: MODES.plan,
    subject: item ? item.title : p?.title ? `Plan: ${p.title}` : undefined,
    clear: item ? () => setSelected(undefined) : undefined,
    basic,
    box: dockBox,
    place: dockKey,
    nav: nx
      ? {
          panes: paneTabs,
          mode: ptab ?? (asksNow.length ? 'asks' : 'chat'),
          go: (t) => setPtab(t as Tab),
        }
      : undefined,
  })
  const set: SetPlan = (v) => {
    if ('org' in v) orgSet.current = true
    sendFields(v)
  }
  const init = useInitiative({ p, set, where, toast })
  if (!p) return <PlanSkeleton tracks={tracks} />
  const ops = sendOps
  // the scenario: the moves being tried, shown on a copy of the plan (whatIf) until Apply; each move is kept at once
  const tried = p.scenario?.ops ?? []
  const whatIf = tried.length ? applyAll(p, tried) : p
  const setTried = (next: Op[]) => {
    remember(path, { ...p, scenario: next.length ? { ops: next, at: new Date().toISOString() } : undefined })
    sendTried(next)
  }
  // yours, added on the server to what is there (the planner's changes may be coming in meanwhile)
  const addTried = (more: Op[]) => {
    remember(path, { ...p, scenario: { ops: [...tried, ...more], at: new Date().toISOString() } })
    sendMore(more)
  }
  const move = (m: Move) => {
    addTried([m])
    // cutting a ticket and bringing it back are easy to do by a slip of the pointer: the toast says which and takes it back
    if (nx && m.op === 'move' && m.cut !== undefined) {
      const t = p.nodes.find((n) => n.id === m.id)?.title ?? 'The ticket'
      toast(m.cut ? `Cut “${t}” from the plan` : `Brought “${t}” back`, 'ok', {
        undo: () => addTried([{ op: 'move', id: m.id, cut: !m.cut }]),
      })
    }
  }
  const shown = paced.length < tried.length ? applyAll(p, paced) : whatIf
  const fresh = paced.length < tried.length || paced.length === tried.length ? paced.at(-1) : undefined
  // what the board draws, with the obligations its workspace's profile adds to what isn't explored yet
  const board = withObligations(shown, profile)
  // said from where no button shows it (a stage, a play, an angle): the reason also as a toast
  const sayTo = say.elsewhere(toast)
  const items = p.nodes.filter((n) => n.kind !== 'goal'),
    made = p.nodes.filter((n) => n.created).length
  const teamName = teams.data?.teams.find((t) => t.id === p.team)?.name
  // the fit: what the appetite holds, and whether the work left lands within it
  const people = p.people ?? Math.max(1, p.project?.members ?? 1),
    pace = p.pace ?? 5
  const f = forecast(whatIf.nodes, people, pace, Date.now(), whatIf.links)
  const appetiteEnd = p.appetite ? Date.parse(p.appetite.from) + p.appetite.weeks * 7 * DAY : undefined
  const fits = appetiteEnd ? f.at <= appetiteEnd : undefined
  const streamIds = planStream(p.nodes, p.links, people, pace).streams.map((x) => x.id)
  const openSet =
    open === 'all' ? new Set(planStream(shown.nodes, shown.links, people, pace).streams.map((x) => x.id)) : open
  const level: Level | undefined = boardOn
    ? 'board'
    : compact
      ? 'overview'
      : table && nx
        ? 'tickets'
        : open === 'all' || (open.size > 0 && streamIds.every((x) => open.has(x)))
          ? 'tickets'
          : open.size === 0
            ? 'streams'
            : undefined
  const setLevel = (l: Level) => {
    if (narrow) setPtab('plan') // (the head's switch and the lane's tabs are one state: the board is a tab here)
    setPrdOn(false)
    setBoardOn(l === 'board')
    setTable(l === 'tickets')
    try {
      localStorage.setItem('plan:view', l === 'board' ? 'board' : 'chart')
    } catch {}
    if (l === 'board') return
    setCompact(l === 'overview')
    setOpen(l === 'tickets' ? 'all' : new Set())
  }
  const toggle = (sid: string) =>
    setOpen((o) => {
      const n = new Set(o === 'all' ? openSet : o)
      if (!n.delete(sid)) n.add(sid)
      return n
    })
  const stages = stagesOf(p, fits, gh),
    stage = stages.find((s) => !s.done)
  const step = (s: Stage) => {
    // creating asks twice, on the header's own button: this step presses it (it then waits for the second press)
    if (s.id === 'linear')
      return gh || p.team
        ? nx && tried.length
          ? setCreateOpen(true)
          : pressCreate()
        : (setTeamsOn(true), setCfg('team'))
    if (s.ask && !p.busy) void sayTo(s.ask)
  }
  const settings = (
    <div className={nx ? 'contents' : 'border-b border-line px-4 py-2 text-meta text-fg-3'}>
      {!nx && (
        <Button
          variant="bare"
          onClick={() => setCfg(cfg ? undefined : 'open')}
          aria-haspopup="dialog"
          className="flex w-full items-center gap-1.5 text-left hover:text-fg-1"
        >
          <span className="min-w-0 flex-1 truncate">
            {checks.data?.org && (
              <>
                {checks.data.org}
                {profile?.off ? ' (compliance off)' : ''} ·{' '}
              </>
            )}
            <span className="capitalize">{p.method}</span> · {p.skill || 'Your planning skill'} ·{' '}
            {gh
              ? `issues in ${checks.data?.repo ?? 'its repository'}`
              : p.project
                ? p.project.name
                : (teamName ?? 'no Linear team yet')}
          </span>
          <span className="text-accent-text">Change</span>
        </Button>
      )}
      <Dialog
        open={!!cfg}
        onClose={() => setCfg(undefined)}
        {...{ title: 'How this plan is made' }}
        description="Its method, its planning skill and where its tickets go"
        size="md"
      >
        <div className="space-y-3 text-meta text-fg-3">
          {(orgsQ.data?.length ?? 0) > 1 && (
            <Chips
              label="Organization"
              value={checks.data?.org ?? ''}
              options={(orgsQ.data ?? []).map((o): [string, string] => [
                o.owner,
                o.personal ? `${o.owner} (you)` : o.owner,
              ])}
              onChange={(o) => void set({ org: o })}
            />
          )}
          {(() => {
            // the repository its work is for: its planner reads it, and the list groups the plans by it
            const repos = orgsQ.data?.find((o) => o.owner === checks.data?.org)?.repos ?? []
            return repos.length ? (
              <div>
                <p className="mb-1 font-semibold uppercase tracking-label text-fg-4">Repository</p>
                <InlineList
                  value={p.repo ?? ''}
                  options={[
                    ...repos.map((r) => ({
                      value: r.includes('/') ? r : `${checks.data?.org}/${r}`,
                      label: r.split('/').pop()!,
                    })),
                  ]}
                  onPick={(v) => void set({ repo: v })}
                />
              </div>
            ) : null
          })()}
          <Chips
            label="Method"
            value={p.method}
            options={[
              ['agile', 'Agile: epics of thin slices'],
              ['waterfall', 'Waterfall: phases in order'],
            ]}
            onChange={(m) => void set({ method: m })}
          />
          <div>
            <p className="mb-1 font-semibold uppercase tracking-label text-fg-4">Planning skill</p>
            <InlineList
              value={p.skill ?? ''}
              options={[
                { value: '', label: 'The one in Settings', hint: inSettings('skills', 'What each feature runs') },
                ...(skills.data ?? []).map((x) => ({ value: x.name, label: x.name })),
              ]}
              onPick={(v) => void set({ skill: v })}
            />
          </div>
          {!p.project && !gh && (
            <div>
              <p className="mb-1 font-semibold uppercase tracking-label text-fg-4">Linear team</p>
              <InlineList
                value={p.team}
                empty={
                  teams.isError
                    ? 'Could not read your Linear teams'
                    : teams.isLoading || !teams.data
                      ? 'Reading your Linear teams…'
                      : 'No teams'
                }
                options={(teams.data?.teams ?? []).map((t) => ({ value: t.id, label: t.name, hint: t.key }))}
                onPick={(v) => {
                  void set({ team: v })
                  if (cfg === 'team') setCfg(undefined)
                }}
              />
            </div>
          )}
          {!gh && checks.data?.org && (
            <div className="border-t border-line pt-3">
              <PlanningRules owner={checks.data.org} toast={toast} onChange={() => refresh(`/plans/${id}/rules`)} />
            </div>
          )}
        </div>
      </Dialog>
    </div>
  )
  const OWN =
    'inline-flex items-center gap-1.5 rounded-ctl px-3 py-1.5 text-small font-semibold text-fg-1 ring-1 ring-line transition-colors hover:bg-hover disabled:opacity-40'
  const planBar = (
    <PlanBar
      chip={{
        stages,
        onStep: step,
        cut: whatIf.nodes
          .filter((n) => n.kind === 'ticket' && n.parent === LATER)
          .map((n) => ({ id: n.id, title: `${n.created?.identifier ? `${n.created.identifier} ` : ''}${n.title}` })),
        onRestore: (id) => move({ op: 'move', id, cut: false }),
        onSelect: setSelected,
      }}
      p={whatIf}
      set={set}
      say={sayTo}
      level={level}
      onLevel={setLevel}
      legend={legend}
      onLegend={() => setLegend(!legend)}
      prdOn={prdOn}
      onPrd={() => setPrdOn(!prdOn)}
      status={
        <Readiness
          whatIf={whatIf}
          company={profile}
          checksOff={!!profile?.off}
          org={checks.data?.org}
          teamKey={teams.data?.teams.find((t) => t.id === p.team)?.key}
          people={people}
          pace={pace}
          points={f.points}
          onAsk={(t) => void sayTo(t)}
          onSelect={setSelected}
          onAdd={(ob) =>
            void ops([
              {
                op: 'add',
                id: `r-${ob.id}`,
                kind: 'ticket',
                title: ob.title,
                description: ob.why,
                parent: p.nodes.find((n) => n.kind === 'goal')?.id,
                covers: [ob.id],
                moscow: 'must',
              },
            ])
          }
        />
      }
      tools={
        <Plays
          p={p}
          whatIf={whatIf}
          people={people}
          pace={pace}
          busy={p.busy}
          onTry={addTried}
          onAsk={(t) => void sayTo(t)}
          colorBy={colorBy}
          onColorBy={setColorBy}
        />
      }
    />
  )
  // where the tickets go: all written (said), being written, or the one button that writes what the tracker does not
  // have yet (asks twice). Everything is planned here first; `pending` is what Write would send (server/planSync.ts;
  // an older server sends none: then it is the items not made yet)
  const left = p.pending ? p.pending.length : p.nodes.length - made
  const leftSays = p.pending?.length ? pendingText(p.pending) : undefined
  const create = (
    <>
      {p.creating ? (
        <span className="inline-flex items-center gap-1.5 text-small text-run-text">
          <Spinner size="sm" />
          Writing {made}/{p.nodes.length}…
        </span>
      ) : left === 0 && made > 0 ? (
        gh && !p.ghProject ? (
          <Btn
            {...(nx ? ({ variant: 'outline', size: 'sm' } as const) : { variant: 'bare', className: OWN })}
            icon={Flag}
            act={addToProject}
            disabled={p.busy}
          >
            Add to a GitHub project
          </Btn>
        ) : p.ghProject ? (
          <a
            href={p.ghProject.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-small font-medium text-ok-text hover:underline"
          >
            <Check className="size-4" />
            In its GitHub project
            <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="inline-flex items-center gap-1 text-small font-medium text-ok-text">
            <Check className="size-4" />
            {gh ? 'On GitHub' : 'In Linear'}
          </span>
        )
      ) : gh || p.team ? (
        // asks twice (Confirm), then creates; the reason it failed is beside the button
        <Confirm
          id="plan-create"
          {...(nx ? ({ variant: 'primary', size: 'sm' } as const) : { variant: 'bare', className: OWN })}
          icon={Flag}
          disabled={!items.length || p.busy}
          tip={
            p.busy
              ? 'It is still drafting'
              : !items.length
                ? 'Nothing to create yet'
                : gh
                  ? `${leftSays ? `${leftSays}: ` : ''}as issues in ${checks.data?.repo ?? 'its repository'}`
                  : leftSays
          }
          confirm={`Confirm: ${left} ${gh ? 'on GitHub' : 'in Linear'}`}
          run={() => api(`${path}/create`, {}) as Promise<Plan>}
          onDone={(r) => remember(path, r)}
        >
          {made ? `Write ${left} ${gh ? 'on' : 'to'} ${where}` : `Create ${gh ? 'on' : 'in'} ${where}`}
        </Confirm>
      ) : (
        <Btn
          {...(nx ? ({ variant: 'primary', size: 'sm' } as const) : { variant: 'bare', className: OWN })}
          icon={Flag}
          disabled={!items.length || p.busy}
          tip={
            p.busy
              ? 'It is still drafting'
              : !items.length
                ? 'Nothing to create yet'
                : !p.project
                  ? 'Pick the Linear team first'
                  : undefined
          }
          onClick={() => {
            setTeamsOn(true)
            setCfg('team')
          }}
        >
          {made ? `Write ${left} to ${where}` : `Create in ${where}`}
        </Btn>
      )}
    </>
  )
  // the new design's head: the plan's name, how it stands, the one primary, and the rest in one menu
  const doneAll = left === 0 && made > 0
  const v = verdictOf(whatIf)
  const moreItems: MenuItem[] = [
    {
      id: 'undo',
      label: 'Undo',
      icon: Undo2,
      keys: '⌘Z',
      disabled: !p.undo || p.busy || p.creating,
      onSelect: () => void back.elsewhere(toast)(true),
    },
    {
      id: 'redo',
      label: 'Redo',
      icon: Redo2,
      keys: '⇧⌘Z',
      disabled: !p.redo || p.busy || p.creating,
      onSelect: () => void back.elsewhere(toast)(false),
    },
    { separator: true },
    ...(tried.length
      ? [
          {
            id: 'discard',
            label: 'Discard the draft',
            icon: Trash2,
            danger: true,
            onSelect: () => {
              const kept = tried
              setTried([])
              toast('Draft discarded', 'ok', { undo: () => setTried(kept) })
            },
          },
        ]
      : []),
    ...(tried.length && !doneAll && !p.creating
      ? [
          {
            id: 'create',
            label: made ? `Write ${left} ${gh ? 'on' : 'to'} ${where}` : `Create ${gh ? 'on' : 'in'} ${where}`,
            icon: Flag,
            disabled: !items.length || p.busy,
            onSelect: () => (gh || p.team ? setCreateOpen(true) : (setTeamsOn(true), setCfg('team'))),
          },
        ]
      : []),
    ...(tried.length ? [{ separator: true as const }] : []),
    ...(p.project
      ? [
          { separator: true as const },
          {
            id: 'sync',
            label: 'Sync with the project',
            icon: RefreshCw,
            hint: p.project.syncedAt
              ? `Synced ${new Date(p.project.syncedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
              : p.project.name,
            disabled: p.busy || p.creating || syncProject.pending,
            onSelect: () => void syncProject.elsewhere(toast)(),
          },
          ...(p.project.url
            ? [
                {
                  id: 'project',
                  label: `Open ${p.project.name} in Linear`,
                  icon: ExternalLink,
                  hint: p.project.lead ? 'You lead it' : 'Adds tickets only',
                  onSelect: () => void window.open(p.project!.url, '_blank', 'noreferrer'),
                },
              ]
            : []),
          { separator: true as const },
        ]
      : []),
    ...(basic
      ? []
      : [
          {
            id: 'key',
            label: legend ? 'Hide the key' : 'Show the key',
            hint: 'What the marks on the map mean',
            onSelect: () => setLegend(!legend),
          },
          {
            id: 'prd',
            label: prdOn ? 'Back to the map' : 'The agreement (PRD)',
            hint: 'What product and engineering agreed',
            onSelect: () => setPrdOn(!prdOn),
          },
          {
            id: 'rules',
            label: 'How this plan is made',
            hint: 'Method, planning skill, where its tickets go, the rules',
            onSelect: () => setCfg(cfg ? undefined : 'open'),
          },
        ]),
  ]
  // the companion pane (the new design): the plan as a live picture. A strip of one fixed row on top says what the planner is
  // changing now, else the draft waiting (strip.tsx); the board under it starts at the same place in every state
  const nowLine = nowOf({
    busy: p.busy,
    creating: p.creating,
    made,
    total: p.nodes.length,
    last: lastOf(paced.at(-1), (x) => shown.nodes.find((n) => n.id === x)?.title),
    drafted: tried.length,
  })
  const strip = (
    <PaneStrip
      lead={init.chip}
      now={nowLine}
      draft={
        tried.length > 0 ? (
          <ScenarioBar
            line
            strip
            p={p}
            whatIf={whatIf}
            people={people}
            pace={pace}
            toast={toast}
            onSet={setTried}
            gh={gh}
          />
        ) : undefined
      }
      tbd={p.tbd}
      nodes={p.nodes}
      onTbd={setSelected}
      onDiscard={() => {
        const kept = tried
        setTried([])
        toast('Draft discarded', 'ok', { undo: () => setTried(kept) })
      }}
    />
  )
  // where the box you pressed is edited (inspector.tsx): the context pane at ultra, the lane's track at wide, a sheet over the lower
  // part of the board at mid, all of it when narrow
  const band = tracks?.band ?? 'wide'
  const inspector = (placement: 'pane' | 'sheet') =>
    selected ? (
      <Inspector
        p={whatIf}
        id={selected}
        placement={placement}
        onOps={ops}
        onMove={move}
        onClose={() => setSelected(undefined)}
      />
    ) : null
  const planPane = (
    <section aria-label="The plan" className="plan-board" data-dock-stage="">
      {strip}
      <div className="relative min-h-0 flex-1">
        {prdOn && !basic ? (
          <PrdPanel p={p} say={sayTo} />
        ) : !shown.nodes.length ? (
          <EmptyBoard busy={!!(p.busy || tried.length)} />
        ) : boardOn ? (
          <PlanBoard
            p={board}
            later={LATER}
            selected={selected}
            onSelect={setSelected}
            asking={asking}
            onAsk={(text, about) => {
              setAsking(about)
              void quick.elsewhere(toast)({ text, about })
            }}
          />
        ) : level === 'tickets' && nx ? (
          <TicketTable
            p={board}
            people={people}
            pace={pace}
            selected={selected}
            onSelect={setSelected}
            open={openSet}
            onToggle={toggle}
          />
        ) : (
          <PlanStream
            p={board}
            noGaps
            narrow={narrow}
            base={tried.length ? p : undefined}
            draft={paced}
            fresh={fresh?.turn && 'id' in fresh ? `${fresh.id}:${paced.length}` : undefined}
            onMove={p.creating ? undefined : move}
            colorBy={basic ? 'epic' : colorBy}
            people={people}
            pace={pace}
            selected={selected}
            onSelect={setSelected}
            onExplore={(g) => !p.busy && void sayTo(explore(g))}
            compact={compact}
            open={compact ? new Set() : openSet}
            onToggle={toggle}
            legend={legend && !basic}
          />
        )}
        {selected && (band === 'mid' || band === 'narrow') && (
          <div className="plan-sheet" data-full={band === 'narrow' ? '' : undefined}>
            {inspector('sheet')}
          </div>
        )}
      </div>
    </section>
  )
  // the lane: the conversation; at wide a box you pressed is edited in its track (the conversation stays mounted, hidden)
  // where the board is a tab of the lane's row (mid and narrow), its views are tabs of that row too: one switch, not two
  const views = [
    { id: 'board', label: 'Board' },
    ...(basic
      ? []
      : [
          { id: 'overview', label: 'Overview' },
          { id: 'streams', label: 'Streams' },
        ]),
    { id: 'tickets', label: 'Tickets' },
    ...(basic ? [] : [{ id: 'prd', label: 'Agreement' }]),
  ]
  const viewValue = prdOn && !basic ? 'prd' : basic && level !== 'board' ? 'tickets' : (level ?? 'streams')
  const onView = (id: string) => {
    setPtab('plan')
    if (id === 'prd') {
      if (!prdOn) setPrdOn(true)
    } else setLevel(id as Level)
  }
  const lane = (
    <>
      <div className="flex min-h-0 flex-1 flex-col" hidden={!!selected && band === 'wide'}>
        <Chat
          narrow={narrow}
          tab={ptab}
          onTab={setPtab}
          calm={tried.length > 0}
          views={narrow ? views : undefined}
          viewValue={viewValue}
          onView={onView}
          p={p}
          toast={toast}
          say={say}
          stage={stage}
          settings={settings}
          onSelect={setSelected}
          onReplay={replayFrom}
          angles={board.gaps ?? []}
          onExplore={(g) => !p.busy && void sayTo(explore(g))}
          picks={picks}
          onPicks={setPicks}
          planPane={beside ? undefined : planPane}
          aside={!basic && !p.busy ? <RulesBar compact p={p} toast={toast} say={sayTo} path={path} /> : undefined}
          top={!basic && p.vision ? <VisionCard p={p} set={set} toast={toast} /> : undefined}
        />
      </div>
      {selected && band === 'wide' && inspector('pane')}
    </>
  )
  return (
    <div className="plan-root flex min-h-0 min-w-0 flex-1 flex-col" data-band={band} data-dock-stage="">
      {nx && (
        <Page
          label="Plan"
          head={
            <PageHead
              fit
              name={<TitleField value={p.title} label="Plan name" onSave={(title) => set({ title })} />}
              sub={
                whatIf.nodes.length ? (
                  <StatusLine
                    className="plan-status"
                    tone={v.short.tone}
                    label={v.short.label}
                    sentence={band === 'wide' || band === 'ultra' ? v.short.rest : undefined}
                  />
                ) : (
                  <span className="plan-status" />
                )
              }
              tools={
                <PlanBar
                  noSwitch={narrow}
                  chip={{
                    stages,
                    onStep: step,
                    cut: whatIf.nodes
                      .filter((n) => n.kind === 'ticket' && n.parent === LATER)
                      .map((n) => ({
                        id: n.id,
                        title: `${n.created?.identifier ? `${n.created.identifier} ` : ''}${n.title}`,
                      })),
                    onRestore: (id) => move({ op: 'move', id, cut: false }),
                    onSelect: setSelected,
                  }}
                  p={whatIf}
                  set={set}
                  say={sayTo}
                  level={level}
                  onLevel={setLevel}
                  legend={legend}
                  onLegend={() => setLegend(!legend)}
                  prdOn={prdOn}
                  onPrd={() => setPrdOn(!prdOn)}
                  status={
                    <Readiness
                      whatIf={whatIf}
                      company={profile}
                      checksOff={!!profile?.off}
                      org={checks.data?.org}
                      teamKey={teams.data?.teams.find((t) => t.id === p.team)?.key}
                      people={people}
                      pace={pace}
                      points={f.points}
                      onAsk={(t) => void sayTo(t)}
                      onSelect={setSelected}
                      onAdd={(ob) =>
                        void ops([
                          {
                            op: 'add',
                            id: `r-${ob.id}`,
                            kind: 'ticket',
                            title: ob.title,
                            description: ob.why,
                            parent: p.nodes.find((n) => n.kind === 'goal')?.id,
                            covers: [ob.id],
                            moscow: 'must',
                          },
                        ])
                      }
                    />
                  }
                  tools={
                    <Plays
                      p={p}
                      whatIf={whatIf}
                      people={people}
                      pace={pace}
                      busy={p.busy}
                      onTry={addTried}
                      onAsk={(t) => void sayTo(t)}
                      colorBy={colorBy}
                      onColorBy={setColorBy}
                    />
                  }
                />
              }
              primary={
                // an initiative's tickets are made by its projects (initiative.tsx: Split, then Put in its tracker)
                p.kind === 'initiative' ? (
                  init.primary
                ) : p.creating ? (
                  create
                ) : tried.length ? (
                  <ApplyDraft p={p} whatIf={whatIf} people={people} pace={pace} toast={toast} gh={gh} />
                ) : (
                  create
                )
              }
              more={[...init.items, ...(init.items.length ? [{ separator: true as const }] : []), ...moreItems]}
              moreLabel="More about this plan"
              help={{
                what: 'A project broken down with an agent while you watch: change it in the chat, try moves as a draft, Apply when it reads right.',
                keys: [
                  ['⌘Z / ⇧⌘Z', 'undo and redo a change'],
                  ['drag', 'a ticket to move it, or to the foot to cut it'],
                ],
              }}
            />
          }
        >
          <History p={p} onBack={back.elsewhere(toast)} keysOnly />
          <Dialog
            open={createOpen && !!tried.length && !doneAll}
            onClose={() => setCreateOpen(false)}
            {...{ title: `Create ${gh ? 'on' : 'in'} ${where}` }}
            description="The draft is not applied yet: only what is in the plan is created."
            size="sm"
          >
            {create}
          </Dialog>
          <div
            className="plan-split"
            data-band={band}
            style={
              {
                '--lane-w': `${tracks?.lane ?? 0}px`,
                '--context-w': `${tracks?.context ?? 0}px`,
              } as React.CSSProperties
            }
          >
            <section
              aria-label={beside ? 'Chat' : 'The plan'}
              className={beside ? 'plan-lane' : 'flex min-w-0 flex-1 flex-col'}
            >
              {lane}
            </section>
            {beside && planPane}
            {beside && band === 'ultra' && (
              <aside aria-label="Properties" className="plan-context">
                {selected ? (
                  inspector('pane')
                ) : (
                  <PlanContext p={whatIf} f={f} init={init} people={people} pace={pace} all={init.all} />
                )}
              </aside>
            )}
          </div>
        </Page>
      )}
      {!nx && (
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
          <input
            defaultValue={p.title}
            key={p.id}
            onBlur={(e) => e.target.value.trim() && e.target.value !== p.title && set({ title: e.target.value })}
            aria-label="Plan name"
            className="-mx-1 min-w-35 flex-1 rounded-chip bg-transparent px-1 text-title font-semibold tracking-tight text-fg-1 outline-none hover:bg-hover focus-visible:bg-surface-1 focus-visible:ring-2 focus-visible:ring-accent/50"
          />
          <History p={p} onBack={back.elsewhere(toast)} />
          <StageBar stages={stages} onStep={step} />
          {create}
        </header>
      )}
      {!nx && (
        <>
          {/* the board on top, the conversation docked under it (on a phone: the conversation alone) */}
          <div ref={split} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto xl:overflow-hidden">
            <section
              aria-label="The plan"
              className="relative flex min-h-min min-w-0 flex-[1.2] flex-col bg-surface-2/40 xl:min-h-0 xl:overflow-y-auto max-lg:flex-none max-lg:border-b max-lg:border-line lg:flex-1"
            >
              {!nx && whatIf.nodes.length > 0 && planBar}
              {!nx && !p.busy && <RulesBar p={p} toast={toast} say={sayTo} path={path} />}
              {!nx && tried.length > 0 && (
                <ScenarioBar p={p} whatIf={whatIf} people={people} pace={pace} toast={toast} onSet={setTried} gh={gh} />
              )}
              {/* beside the conversation (lg) the map takes what is left; stacked over it (a narrow window) it keeps a height of its own and the section scrolls */}
              <div className="relative min-h-96 flex-1 xl:min-h-56 max-lg:h-110 max-lg:flex-none">
                {/* the plan, or the draft on top of it: a first draft (nothing applied yet) is drawn too, not only once applied */}
                {prdOn ? (
                  <PrdPanel p={p} say={sayTo} />
                ) : !shown.nodes.length ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                    <Sparkles className="size-7 text-accent-text" />
                    <p className="text-body font-semibold text-fg-1">
                      {p.busy || tried.length ? 'Drawing the plan…' : 'The plan draws itself here'}
                    </p>
                    {!(p.busy || tried.length) && (
                      <p className="max-w-sm text-small text-fg-3">
                        Each epic a stream flowing into the goal, its tickets along it when they would be worked on, and
                        the time it is worth marked.
                      </p>
                    )}
                  </div>
                ) : (
                  <PlanStream
                    p={board}
                    noGaps={wide}
                    base={tried.length ? p : undefined}
                    draft={paced}
                    fresh={fresh?.turn && 'id' in fresh ? `${fresh.id}:${paced.length}` : undefined}
                    onMove={p.creating ? undefined : move}
                    colorBy={colorBy}
                    people={people}
                    pace={pace}
                    selected={selected}
                    onSelect={setSelected}
                    onExplore={(g) => !p.busy && void sayTo(explore(g))}
                    compact={compact}
                    open={compact ? new Set() : openSet}
                    onToggle={toggle}
                    legend={legend}
                  />
                )}
                {selected && (
                  <Inspector
                    p={whatIf}
                    id={selected}
                    onOps={ops}
                    onMove={move}
                    onClose={() => setSelected(undefined)}
                  />
                )}
              </div>
            </section>
            <Tip text="Drag to resize · double-click to reset">
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize the board and the conversation"
                onPointerDown={dragDock}
                onDoubleClick={() => {
                  setDock(undefined)
                  keepDock()
                }}
                className="group relative hidden h-px shrink-0 cursor-row-resize bg-line lg:block"
              >
                <span className="absolute inset-x-0 -bottom-1.5 -top-1.5 group-hover:bg-accent/20" />
              </div>
            </Tip>
            <section
              aria-label="Chat"
              style={dock ? ({ '--dock': `${dock}px` } as React.CSSProperties) : undefined}
              className={`flex min-h-0 shrink-0 flex-col bg-surface-1/60 max-lg:h-110 lg:flex-none ${dock ? 'lg:h-[var(--dock)]' : 'lg:h-[clamp(340px,36%,460px)] xl:h-[clamp(260px,34%,460px)]'}`}
            >
              {p.vision && <VisionCard p={p} set={set} toast={toast} />}
              <Chat
                calm={tried.length > 0}
                p={p}
                toast={toast}
                say={say}
                stage={stage}
                settings={settings}
                onSelect={setSelected}
                onReplay={replayFrom}
                angles={board.gaps ?? []}
                onExplore={(g) => !p.busy && void sayTo(explore(g))}
              />
            </section>
          </div>
        </>
      )}
    </div>
  )
}
