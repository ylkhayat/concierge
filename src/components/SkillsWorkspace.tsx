// The Skills workspace: your skills and the company's, how much each is used and how well it works, what is trending,
// and what to change, always weighing the goal against the cost (its runs, and the tokens it takes to load). Read from
// /skills/view (server/skills.ts); changes are proposed by a model on demand, and nothing changes until you act.
import { Swap } from '../design/Swap.tsx'
import { Tip } from '../design/Tip.tsx'
import { Empty } from '../design/Empty.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Copy,
  FolderGit2,
  Layers,
  Minus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand,
  Workflow,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Advice, Installed, SkillRow, Source } from '../../server/skills.ts'
import { api, param } from '../lib.ts'
import type { Say } from '../toast.ts'
import { BESIDE, PageHead, useBoxWidth, useRowKeys } from '../next/kit/PageHead.tsx'
import { refresh, useApi } from '../query.ts'
import { ROLES, useJoined, type Role, type RolesView } from '../role.ts'
import { Slot } from '../design/Slot.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Tabs } from './Tabs.tsx'
import { Btn, Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { Menu, Select } from '../design/Menu.tsx'
import { useAct } from '../act.ts'
import { Spinner } from '../design/Spinner.tsx'
import { ListRow, SectionLabel } from '../next/kit/Row.tsx'
import { Dot } from '../design/Dot.tsx'
import type { HealthView } from '../../server/skillHealthRun.ts'
import {
  band,
  BAND_LABEL,
  healthByName,
  healthOf,
  tabOf,
  tokensNowAndAfter,
  TOKENS_A_LOAD,
  waits,
  type HealthRow,
  type Tab,
} from './skillHealth/join.ts'
import { More, ScoreCell, Weakest, WaitsOnYou } from './skillHealth/Overview.tsx'
import { SetBody, SetPrimary, useSetReview, type SetOf } from './skillHealth/SetPage.tsx'
import { SkillColumns, useSkillHealth } from './skillHealth/SkillSections.tsx'
import { BiggestSavings } from './skillHealth/Cost.tsx'
import { useHealthAct } from './skillHealth/SkillHealth.tsx'
import { ChangePage, ChangeRows, useChanges, useSendChange } from './skillHealth/Change.tsx'
import { escapeOf, opening, skillsVerbs } from './skillHealth/chat.ts'
import { openSkill } from './skillHealth/openSkill.ts'
import { useDockVerbs } from '../next/dock/verbs.ts'
import { dock } from '../next/dock/store.ts'
import { Chip } from '../design/Chip.tsx'
type Owner = Role | 'shared'

type Row = SkillRow & { before: number; source: Source; tokens?: number; mode?: string; others?: true }
type View = {
  days: number
  runs: number
  withSkill: number
  skills: Row[]
  installed: Installed[]
  perDay: Record<string, number>
  advice: Advice[]
}
type Improve = import('../../server/skills.ts').Improvement
type Suggest = { suggestions: (Advice & { change: string })[]; costUsd: number; from: number; at: string; days: number }
/** A proposal as the server keeps it: the last one written, whether one is being written now, and why the last try failed. */
type Kept<T> = { result?: T; busy: boolean; error?: string }
const ago = (at: string) => {
  const m = Math.round((Date.now() - Date.parse(at)) / 60_000)
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
type Toast = Say
type Sort = 'used' | 'trending' | 'work' | 'score' | 'tokens'

const SOURCE: Record<Source, string> = {
  mine: 'Yours',
  company: 'Organization',
  source: 'Skill source',
  plugin: 'Plugin',
}
/** Runs in the period's first half and its second: the trend, from inside the period itself. */
const halves = (perDay: Record<string, number>, days: number): [number, number] => {
  const mid = new Date(Date.now() - (days / 2) * 86400_000).toISOString().slice(0, 10)
  let early = 0,
    late = 0
  for (const [d, n] of Object.entries(perDay))
    if (d < mid) early += n
    else late += n
  return [early, late]
}
const tok = (n?: number) =>
  n == null ? '–' : n >= 1_000_000 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
const pct = (x: number) => (x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`)
const dayList = (days: number) => {
  const n = Math.min(days, 90)
  return Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86400_000).toISOString().slice(0, 10))
}
const shortDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
// a skill with no runs in the period: still listed, so the unused show up
const idle = (i: Installed): Row => ({
  name: i.name,
  source: i.source,
  tokens: i.tokens,
  mode: i.mode,
  others: i.others,
  before: 0,
  runs: 0,
  done: 0,
  failed: 0,
  cancelled: 0,
  costUsd: 0,
  turns: 0,
  steers: 0,
  refusedRuns: 0,
  followed: 0,
  lastAt: '',
  kinds: {},
  score: 0,
  verdict: 'few',
  reasons: [],
  recent: [],
  perDay: {},
})
/** The four parts of a skill's score, as server/skills.ts weighs them. */
const parts = (r: Row) => {
  const judged = r.runs - r.cancelled
  return [
    { label: 'Finished', weight: 40, v: judged ? r.done / judged : 1, note: `${r.done} of ${judged}` },
    {
      label: 'Right the first time',
      weight: 25,
      v: r.runs ? 1 - r.followed / r.runs : 1,
      note: `${r.followed} run again`,
    },
    {
      label: 'Little of your help',
      weight: 20,
      v: r.runs ? 1 - Math.min(1, r.steers / r.runs / 2) : 1,
      note: `${r.runs ? (r.steers / r.runs).toFixed(1) : 0} messages a run`,
    },
    {
      label: 'No tool refused',
      weight: 15,
      v: r.runs ? 1 - r.refusedRuns / r.runs : 1,
      note: `${r.refusedRuns} refused`,
    },
  ]
}

/** A chart's real width, so its text and marks are drawn at their true size instead of scaled with the box. */
function useWidth(fallback = 640) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(fallback)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function Trend({ now, before }: { now: number; before: number }) {
  if (!before && !now) return <span className="text-meta text-fg-4">–</span>
  const d = before ? Math.round(((now - before) / before) * 100) : 100
  const Icon = d > 5 ? ArrowUpRight : d < -5 ? ArrowDownRight : Minus
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-meta tabular-nums ${d > 5 ? 'text-ok-text' : d < -5 ? 'text-fail-text' : 'text-fg-3'}`}
    >
      <Icon className="size-3.5" />
      {before ? `${d > 0 ? '+' : ''}${d}%` : 'new'}
    </span>
  )
}

/** A row's runs per day, as a line: the shape, not the values (those are in the row). */
function Spark({
  perDay,
  days,
  w = 56,
  h = 16,
}: {
  perDay: Record<string, number>
  days: number
  w?: number
  h?: number
}) {
  const ds = dayList(days),
    max = Math.max(1, ...ds.map((d) => perDay[d] ?? 0))
  const pts = ds
    .map((d, i) => `${(i / Math.max(1, ds.length - 1)) * w},${h - 1 - ((perDay[d] ?? 0) / max) * (h - 2)}`)
    .join(' ')
  return (
    <svg width={w} height={h} className="shrink-0 overflow-visible" aria-hidden>
      <polyline
        points={pts}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity={Object.keys(perDay).length ? 0.9 : 0.25}
      />
    </svg>
  )
}

/** Runs per day: thin bars on a baseline, the busiest day as the scale, dates under it, the day's value on hover. */
function DayChart({
  perDay,
  days,
  label,
  height = 120,
  bare,
}: {
  /** not said: the days are on their way (the chart keeps its box: its lines and dates, no bar and no scale yet) */
  perDay?: Record<string, number>
  days: number
  label: string
  height?: number
  /** inside a section of its own: no card around it */
  bare?: boolean
}) {
  const loading = !perDay
  perDay ??= {}
  const ds = dayList(days),
    max = Math.max(1, ...ds.map((d) => perDay[d] ?? 0))
  const [at, setAt] = useState<number>()
  const [ref, W] = useWidth()
  const H = height,
    gap = 2,
    bw = Math.max(1, W / ds.length - gap)
  const shown = at != null ? ds[at] : undefined
  return (
    <figure className={bare ? 'pt-3' : 'card p-4'} aria-busy={loading || undefined}>
      <figcaption className="mb-3 flex items-baseline gap-2">
        <span className="text-small font-medium text-fg-1">{label}</span>
        <span className="ml-auto text-meta tabular-nums text-fg-3">
          {shown ? (
            <>
              <b className="font-semibold text-fg-1">{perDay[shown] ?? 0}</b> on {shortDay(shown)}
            </>
          ) : null}
        </span>
      </figcaption>
      <div ref={ref}>
        <svg
          width={W}
          height={H + 32}
          className="block overflow-visible"
          role="img"
          aria-label={`${label}: at most ${max} a day`}
          onMouseLeave={() => setAt(undefined)}
        >
          {!loading && (
            <text x={W} y="9" textAnchor="end" className="fill-fg-4 text-micro tabular-nums">
              {max} a day
            </text>
          )}
          <g transform="translate(0 14)">
            <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--line)" />
            <line x1="0" x2={W} y1="0.5" y2="0.5" stroke="var(--line)" strokeDasharray="2 4" />
            {ds.map((d, i) => {
              const v = perDay[d] ?? 0,
                bh = (v / max) * (H - 4)
              return (
                <g key={d} onMouseEnter={() => setAt(i)}>
                  <rect x={i * (bw + gap)} y="0" width={bw + gap} height={H} fill="transparent" />
                  {v > 0 && (
                    <rect
                      x={i * (bw + gap)}
                      y={H - bh}
                      width={bw}
                      height={bh}
                      rx={Math.min(3, bw / 2)}
                      fill="var(--accent)"
                      opacity={at == null || at === i ? 1 : 0.45}
                    />
                  )}
                </g>
              )
            })}
            {[0, Math.floor(ds.length / 2), ds.length - 1].map((i) => (
              <text
                key={i}
                x={i * (bw + gap) + bw / 2}
                y={H + 14}
                textAnchor={i === 0 ? 'start' : i === ds.length - 1 ? 'end' : 'middle'}
                className="fill-fg-4 text-micro"
              >
                {shortDay(ds[i])}
              </text>
            ))}
          </g>
        </svg>
      </div>
    </figure>
  )
}

/** Where the tokens go: what loading each skill cost over its runs, the biggest first, as a share of all of it. */
function TokenShare({ rows, onPick }: { rows?: Row[]; onPick: (n: string) => void }) {
  const by = (rows ?? [])
    .map((r) => ({ r, n: (r.tokens ?? 0) * r.runs }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
  const all = by.reduce((t, x) => t + x.n, 0)
  return (
    <section className="card sk-list">
      <SectionLabel>
        <Tip text="Tokens a load × runs: what loading each skill's files cost over the period, as a share of all of it">
          <span>Where the tokens go</span>
        </Tip>
      </SectionLabel>
      <Slot
        fill
        state={!rows ? 'loading' : all ? 'ready' : 'empty'}
        empty={<Empty quiet title="No skill loaded in this period" />}
      >
        <More
          rows={by.map(({ r, n }) => (
            <ListRow
              key={r.name}
              title={r.name}
              slots={[
                {
                  w: 128,
                  node: (
                    <span className="block h-1.5 w-full rounded-full bg-fill">
                      <span
                        className="block h-1.5 rounded-full bg-accent"
                        style={{ width: `${Math.max(2, (n / by[0].n) * 100)}%` }}
                      />
                    </span>
                  ),
                },
                { w: 40, node: <span className="nums text-meta text-fg-3">{pct(n / all)}</span> },
              ]}
              onClick={() => onPick(r.name)}
            />
          ))}
        />
      </Slot>
    </section>
  )
}

const Kpi = ({
  label,
  value,
  sub,
  loading,
  children,
}: {
  label: React.ReactNode
  value: React.ReactNode
  sub?: React.ReactNode
  /** the number is on its way: a bar on its line, and the line under it kept */
  loading?: boolean
  children?: React.ReactNode
}) => (
  <Stack gap={1} className="px-4 py-3" aria-busy={loading || undefined}>
    <span className="label text-fg-4">{label}</span>
    <span className="text-display font-semibold tabular-nums tracking-tight text-fg-1">
      {loading ? <span aria-hidden className="skel-bar inline-block w-12 align-middle" /> : value}
    </span>
    {loading ? (
      <span className="text-meta">{'\u00a0'}</span>
    ) : (
      sub && <span className="text-meta text-fg-3">{sub}</span>
    )}
    {children}
  </Stack>
)

// whose a skill is: one of your roles' or shared with all of them. Whichever it is, you can change it from here
export function SkillsWorkspace({ toast }: { toast: Toast }) {
  const joined = useJoined()
  const roles = useApi<RolesView>('/roles', { staleTime: 60_000 })
  const owner = (name: string): Owner => roles.data?.owners[name] ?? 'developer'
  const [days, setDays] = useState(30)
  // cached per period: the counting reads every run's log, so coming back shows the last answer while it refreshes
  const q = useApi<View>(`/skills/view?days=${days}`, { staleTime: 5 * 60_000, placeholderData: (prev) => prev })
  // the skills Concierge itself runs (Settings → What each feature runs): in use, though no agent run loads them
  const method = useApi<{ features: { label: string; skill: string }[] }>('/method', { staleTime: 5 * 60_000 })
  const feature = useMemo(() => new Map((method.data?.features ?? []).map((f) => [f.skill, f.label])), [method.data])
  const v = q.data
  // each skill's health (its six scores, findings, pending change) beside its runs, in one list
  const hq = useApi<HealthView>('/skills/health')
  const hv = hq.data
  const health = useMemo(
    () =>
      hv
        ? healthByName(hv, new Map((v?.installed ?? []).map((i) => [i.name, i.source])))
        : new Map<string, HealthRow>(),
    [hv, v],
  )
  // Yours (the sources you added, grouped by source, and yours on this machine only), Organization, Other
  const [tab, setTab] = useState<Tab>('yours')
  const [opened, setOpened] = useState<Set<string>>(new Set()) // Other's groups you opened (closed at first)
  const [sort, setSort] = useState<Sort>('used')
  // a skill or a change named by the link (?skill=, ?change=) is open from the first frame
  const [sel, setSelState] = useState<string | undefined>(() => param('skill'))
  // the list is its own pane when the view is too narrow to hold it beside the skill
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root)
  const beside = width >= BESIDE
  // under 1280px of the view the list gives its room to the names (no sparkline), so two names never end alike
  const compact = width < 1280
  const [pane, setPane] = useState<'list' | 'detail'>(() =>
    param('skill') || param('change') || param('source') ? 'detail' : 'list',
  )
  // the period belongs to what the charts show, so it sits in the open page's head; the list's own head holds it only when the list is alone
  const period = (
    <Tabs
      size="sm"
      label="Period"
      value={String(days)}
      onChange={(d) => setDays(Number(d))}
      options={['7', '30', '90'].map((d) => ({ id: d, label: `${d}d` }))}
    />
  )
  // a skill source selected (its name in the list, clicked): the chat box talks to it (skillHealth/chat.ts)
  // (named by the link, ?source=<its key>: its set is open from the first frame)
  const [source, setSource] = useState<{ key: string; name: string } | undefined>(() => {
    const key = param('source')
    return key ? { key, name: key } : undefined
  })
  const esc = escapeOf({ beside, pane, skill: sel, source })
  useRowKeys(
    root,
    esc === 'list'
      ? () => setPane('list')
      : esc === 'clear'
        ? () => {
            setSelState(undefined)
            setSource(undefined)
          }
        : undefined,
  )
  const back = !beside ? (
    <Button variant="ghost" size="sm" icon={ArrowLeft} label="All skills" onClick={() => setPane('list')} />
  ) : undefined
  // a change across skills open in the main pane (skillHealth/Change.tsx); one is started from the chat box (chat.ts)
  const [change, setChangeState] = useState<{ id: string } | undefined>(() => {
    const id = param('change')
    return id ? { id } : undefined
  })
  const setSel = (n?: string) => {
    setSelState(n)
    setSource(undefined)
    setChangeState(undefined)
    setPane('detail')
  }
  const openChange = (c: { id: string }) => {
    setChangeState(c)
    setSource(undefined)
    setSelState(undefined)
    setPane('detail')
  }
  // a change drafted from the chat box opens here, when it is drafted (its command may have been typed on another page)
  useEffect(() => {
    const take = () => {
      const id = opening.take()
      if (id) openChange({ id })
    }
    take()
    return opening.subscribe(take)
  }, [])
  // a skill opened from elsewhere (the Inbox's line for a ready plan): its page, with its plan
  useEffect(() => {
    const take = () => {
      const n = openSkill.take()
      if (n) setSel(n)
    }
    take()
    return openSkill.subscribe(take)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const load = () => refresh('/skills/view')
  useEffect(() => {
    if (q.error && v) toast((q.error as Error).message, 'error')
  }, [q.error]) // with nothing read yet the list says so itself

  const listed = useMemo((): { all: Row[]; placed: Map<string, ReturnType<typeof tabOf>>; byTab?: Row[] } => {
    if (!v) return { all: [], placed: new Map() }
    const used = new Map(v.skills.map((s) => [s.name, s]))
    const all = [...v.skills, ...v.installed.filter((i) => !used.has(i.name)).map(idle)]
    // a skill health checked that neither the runs nor this machine's list name (a source's, not linked here)
    const listed = new Set(all.map((r) => r.name))
    for (const [name, h] of health)
      if (!listed.has(name))
        all.push(
          idle({
            name,
            source: hv?.places.find((p) => p.key === h.place)?.kind === 'plugin' ? 'plugin' : 'source',
            tokens: h.tokens,
          }),
        )
    // the tab's skills, grouped (its source, its plugin), each group sorted below
    const placed = new Map(all.map((r) => [r.name, tabOf(r, health.get(r.name), hv?.places ?? [])]))
    const key: Record<Sort, (r: Row) => number> = {
      used: (r) => r.runs,
      trending: (r) => {
        const [a, b] = halves(r.perDay, days)
        return b - a
      },
      work: (r) => (r.runs >= 3 ? 100 - r.score : -1),
      score: (r) => {
        const h = health.get(r.name)
        return h?.score ? 100 - h.score.overall : -1
      },
      tokens: (r) => (r.tokens ?? 0) * Math.max(1, r.runs),
    }
    const sorted = all.sort((a, b) => key[sort](b) - key[sort](a) || a.name.localeCompare(b.name))

    const g = (r: Row) => placed.get(r.name)!
    return {
      all: sorted,
      placed,
      byTab: [...sorted].sort((a, b) => g(a).order - g(b).order || g(a).group.localeCompare(g(b).group)),
    }
  }, [v, sort, days, health, hv])
  const placed = listed.placed
  const counts = { yours: 0, org: 0, other: 0 } as Record<Tab, number>
  for (const r of listed.all) counts[placed.get(r.name)!.tab]++
  const rows = (listed.byTab ?? []).filter((r) => placed.get(r.name)!.tab === tab)
  // the skill the link names stands under another tab: that tab, once the list is read
  const linked = useRef(param('skill'))
  useEffect(() => {
    const at = linked.current && placed.get(linked.current)?.tab
    if (!at) return
    linked.current = undefined
    setTab(at)
  }, [placed])
  // the Overview's totals and what waits on you: your skills (and your organization's with a change waiting)
  const counted = useMemo(() => {
    const names = new Set(
      listed.all
        .filter((r) => {
          const t = placed.get(r.name)?.tab
          return t === 'yours' || (t === 'org' && waits(health.get(r.name)))
        })
        .map((r) => r.name),
    )
    const keys = new Set([...health].filter(([n]) => names.has(n)).map(([, h]) => h.key))
    return {
      v: v && { ...v, skills: v.skills.filter((x) => names.has(x.name)) },
      health: new Map([...health].filter(([n]) => names.has(n))),
      hv: hv && {
        ...hv,
        skills: hv.skills.filter((h) => keys.has(h.key)),
        held: hv.held.filter((x) => names.has(x.name)),
      },
    }
  }, [listed, health, hv, v])
  const cur = rows.find((r) => r.name === sel)
  // the chat box on these pages (next/dock/verbs.ts): words draft a change, from the skill open; on a change, a redraft's note
  const changes = useChanges()
  const say = (m: string, tone?: 'move' | 'hint') => dock.say(m, undefined, tone)
  const sendChange = useSendChange(say)
  // "sync it now" on a source selected: that source alone fetched and checked (Check for updates fetches every one)
  const sync = useAct((key: string) =>
    api('/skills/health/update', { key }).then((r: { error?: string }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/health')
    }),
  )
  // one skill's edit, in place: Analyse with the owner's words, joined to the change waiting on it
  const editKey = cur && health.get(cur.name)?.key
  const edit = useAct((wish: string) => api('/skills/health/analyse', { key: editKey, wish }), {
    onDone: (r: { error?: string }) => (r?.error ? say(r.error, 'hint') : refresh('/skills/health')),
    onError: (e) => say(e.message, 'hint'),
  })
  // a source: picked by a click on its name, dropped by Esc, a click on the list's empty room or the chip's General
  const pickSource = (s: { key: string; name: string }) => {
    setSelState(undefined)
    setChangeState(undefined)
    setSource(s)
    setPane('detail')
  }
  const clearAll = () => {
    setSelState(undefined)
    setChangeState(undefined)
    setSource(undefined)
  }
  const open = change && changes.data?.changes.find((c) => c.id === change.id)
  useDockVerbs(
    skillsVerbs(
      {
        skill: !change && (beside || pane === 'detail') ? cur?.name : undefined,
        change: change && { id: change.id, status: open?.status ?? 'ready', title: open?.title },
        source,
        others: source
          ? hv?.places.find((p) => p.key === source.key)?.owned === false
          : !change && !!cur && (health.get(cur.name)?.yours === false || !!cur.others),
      },
      say,
      sendChange,
      {
        sync: (key) => sync.run(key),
        edit: (wish) => edit.run(wish),
        clear: clearAll,
        names: listed.all.map((r) => r.name),
      },
    ),
  )
  const watch = [...counted.health.values()].filter(waits).length + (counted.hv?.held.length ?? 0)

  return (
    <div ref={root} className={`h-full min-h-0 flat ${beside ? 'own-list' : 'flex'}`}>
      <aside className={beside ? 'shell-list' : pane === 'list' ? 'flex w-full shrink-0 flex-col' : 'hidden'}>
        <PageHead
          name="Skills"
          sub={
            v
              ? `${rows.length} skill${rows.length === 1 ? '' : 's'}${watch ? ` · ${watch} wait${watch === 1 ? 's' : ''} on you` : ''}`
              : undefined
          }
          help={{
            what: 'Every skill the agents can load: how often it ran, how it scored, and what to change.',
            keys: [
              ['j / k', 'walk the skills'],
              ['↵', 'open one'],
              ['Esc', 'back to the overview'],
            ],
          }}
          primary={beside ? undefined : period}
        />
        <div className="space-y-2.5 pb-2 px-5">
          <Tabs
            as="tab"
            size="sm"
            full
            label="Skills to show"
            value={tab}
            onChange={setTab}
            options={(['yours', 'org', 'other'] as const).map((t) => ({
              id: t,
              title:
                t === 'yours'
                  ? 'The skills of the sources you added, by source, and yours on this machine only'
                  : t === 'org'
                    ? "Your organization's skills"
                    : 'Plugins and the rest: their health is checked on demand',
              label: `${t === 'yours' ? 'Yours' : t === 'org' ? 'Organization' : 'Other'} ${counts[t]}`,
            }))}
          />
          <Select
            size="sm"
            label="Sort"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'used', label: 'Runs', short: 'Sort: Runs' },
              { value: 'trending', label: 'Trend', short: 'Sort: Trend' },
              { value: 'score', label: 'Health, worst first', short: 'Sort: Health' },
              { value: 'tokens', label: 'Tokens', short: 'Sort: Tokens' },
            ]}
          />
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto pb-3 border-t border-line"
          // (the list's empty room: a click there is the page in general again)
          onClick={(e) => e.target === e.currentTarget && (sel || source || change) && clearAll()}
        >
          <Button
            variant="ghost"
            onClick={() => setSel(undefined)}
            aria-current={!sel && !change && !source}
            className={`flex w-full !justify-between rounded-none !px-5 py-2 text-left ${!sel && !change && !source && beside ? 'sel-row' : ''}`}
          >
            <span className="text-small font-medium text-fg-1">Overview</span>
            <span className="text-meta text-fg-3">totals and what to do</span>
          </Button>
          {/* the changes and the skills are two reads: both drawn when both are there, so neither pushes the other down.
              Only the state shown takes room (hold={false}): how many skills there are is not known before the answer,
              and nothing stands under the list */}
          <Slot
            hold={false}
            state={!v ? (q.isError ? 'failed' : 'loading') : changes.data || changes.isError ? 'ready' : 'loading'}
            loading={
              <p className="flex items-center gap-2 p-4 text-small text-fg-3">
                <Spinner size="md" />
                Reading the runs…
              </p>
            }
            failed={
              <p role="alert" className="p-4 text-small text-fail-text">
                Couldn’t read the runs.
                <Button variant="quiet" onClick={() => void q.refetch()} className="ml-2">
                  Try again
                </Button>
              </p>
            }
          >
            <ChangeRows current={change?.id} onOpen={(id) => openChange({ id })} />
            {groupsOf(rows, (r) => placed.get(r.name)!.group).map(({ group, items }) => {
              const shut = tab === 'other' && !opened.has(group)
              return (
                <section key={group} className="[--pane-pad:1.25rem]">
                  <GroupHead
                    place={hv?.places.find((p) => p.kind === 'source' && p.label === group)}
                    selected={source}
                    onSelect={pickSource}
                    name={group}
                    n={items.length}
                    fold={tab === 'other' ? shut : undefined}
                    onFold={() =>
                      setOpened((o) => {
                        const n = new Set(o)
                        if (n.has(group)) n.delete(group)
                        else n.add(group)
                        return n
                      })
                    }
                  />
                  {!shut && (
                    <div className="lstack-rows">
                      {items.map((r) => (
                        <NextRow
                          key={r.name}
                          r={r}
                          h={health.get(r.name)}
                          days={days}
                          feature={feature.get(r.name)}
                          analysing={!!hv?.analysing.includes(health.get(r.name)?.key ?? '')}
                          compact={compact}
                          current={sel === r.name && beside}
                          onClick={() => setSel(r.name)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )
            })}
          </Slot>
        </div>
      </aside>
      <main className={`min-w-0 flex-1 overflow-hidden ${!beside && pane === 'list' ? 'hidden' : ''}`}>
        <div className="h-full">
          {!beside && pane === 'list' ? null : !v && q.isError ? (
            <p className="px-5 pt-3 text-small text-fg-3">
              The numbers did not load. Press Try again on the left; your skills are untouched.
            </p>
          ) : change ? (
            <ChangePage key={change.id} id={change.id} lead={back} onPick={setSel} />
          ) : source ? (
            // a source's row opens its skills as one set, as a stack's row opens its stack (skillHealth/SetPage.tsx)
            <SetOfSource source={source} lead={back} onChange={openChange} onPick={setSel} />
          ) : !v && sel ? (
            // a skill opened by its link, the list still being read: its page, each part on its way in its place
            <Page skill head={<PageHead fit lead={back} name={<h1 className="type-title truncate">{sel}</h1>} />}>
              <SkillColumns health usage={<Usage />} />
            </Page>
          ) : cur ? (
            <Detail
              onChange={openChange}
              key={cur.name}
              lead={back}
              tools={beside ? period : undefined}
              r={cur}
              days={days}
              toast={toast}
              owner={owner(cur.name)}
              joined={joined}
              feature={feature.get(cur.name)}
              h={health.get(cur.name)}
              onRemoved={() => {
                setSel(undefined)
                void load()
              }}
            />
          ) : (
            <Overview
              lead={back}
              tools={beside ? period : undefined}
              v={counted.v}
              days={days}
              rows={listed.all.filter((r) => counted.health.has(r.name) || placed.get(r.name)?.tab === 'yours')}
              hv={v ? counted.hv : undefined}
              health={counted.health}
              onPick={setSel}
              toast={toast}
            />
          )}
        </div>
      </main>
    </div>
  )
}

/** One skill in the list, its runs on the second line and its health at the right (radar and score). */
function NextRow({
  r,
  h,
  days,
  feature,
  analysing,
  compact,
  current,
  onClick,
}: {
  r: Row
  h?: HealthRow
  days: number
  feature?: string
  analysing: boolean
  compact: boolean
  current: boolean
  onClick: () => void
}) {
  const state = h?.removed
    ? 'removed'
    : h?.held
      ? 'held'
      : analysing
        ? 'analysing'
        : waits(h)
          ? `${h!.proposal!.edits - h!.proposal!.rejected} edit${h!.proposal!.edits - h!.proposal!.rejected === 1 ? '' : 's'} wait`
          : r.mode === 'off'
            ? 'off here'
            : r.source === 'company'
              ? r.mode === 'always'
                ? 'always'
                : 'by fit'
              : ''
  const tone = h?.held ? 'fail' : band(h?.score?.overall)
  return (
    <ListRow
      size="2"
      current={current}
      onClick={onClick}
      label={r.name}
      lead={<Dot tone={tone} label={h?.held ? 'Held' : BAND_LABEL[tone]} />}
      title={
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={`truncate ${r.runs || feature ? 'text-fg-1' : 'text-fg-3'}`}>{r.name}</span>
          {feature && (
            <Tip text={`Concierge runs it: ${feature}`}>
              <Workflow className="size-3 shrink-0 text-fg-4" aria-label={`Concierge runs it: ${feature}`} />
            </Tip>
          )}
        </span>
      }
      sub={
        <span className="nums">
          {r.runs ? `${r.runs} run${r.runs === 1 ? '' : 's'}` : 'No runs'}
          {r.tokens != null ? ` · ${tok(r.tokens)} tokens` : ''}
          {state && <span className={h?.held || waits(h) ? 'text-fg-2' : ''}> · {state}</span>}
        </span>
      }
      slots={[
        ...(compact ? [] : [{ w: 56, node: <Spark perDay={r.perDay} days={days} /> }]),
        { w: 52, node: <ScoreCell h={h} /> },
      ]}
    />
  )
}

/**
 * A skill's page and the overview have the same head (PageHead) and one scroll region under it.
 * `skill`: a skill's page, whose measure grows on a wide screen (its own columns, SkillColumns).
 */
function Page({
  head,
  children,
  rows = '',
  skill,
}: {
  head: ReactNode
  children: ReactNode
  /** the page's own rows (the Overview's fill the window: views.css .sk-over) */
  rows?: string
  skill?: boolean
}) {
  return (
    <Stack className="h-full min-h-0" data-skill-page={skill ? '' : undefined}>
      <div className="sk-head flex-none">{head}</div>
      <div className="stage dock-clear min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {/* one column, its parts a step of the scale apart */}
        <Grid cols={1} gap={4} className={`sk-page px-pane-pad ${rows}`}>
          {children}
        </Grid>
      </div>
    </Stack>
  )
}

/** A source's page: its skills read as one set, and the structure proposed for them. */
function SetOfSource({
  source,
  lead,
  onChange,
  onPick,
}: {
  source: { key: string; name: string }
  lead?: ReactNode
  onChange: (c: { id: string }) => void
  onPick: (n: string) => void
}) {
  // (the server marks it stale as a review starts and ends: live.ts)
  const sets = useApi<{ sets: SetOf[] }>('/skills/sets')
  const set = sets.data?.sets.find((x) => x.place === source.key)
  const review = useSetReview(source.key)
  return (
    <Page
      head={
        <PageHead
          fit
          lead={lead}
          name={<h1 className="type-title truncate">{set?.label ?? source.name}</h1>}
          sub={set ? `${set.skills} skills${set.owned ? ', read as one set' : ''}` : undefined}
          primary={<SetPrimary set={set} />}
          tools={
            set?.owned &&
            set.review && (
              <Button
                variant="ghost"
                size="sm"
                icon={RefreshCw}
                act={review}
                busy={set.reviewing || review.pending}
                busyText="Reviewing"
              >
                Review again
              </Button>
            )
          }
        />
      }
    >
      <SetBody set={set} onChange={onChange} onPick={onPick} />
    </Page>
  )
}

/** Nothing picked: the totals, where each skill stands, what costs the most, what moves, and what to do. */
function Overview({
  lead,
  tools,
  v,
  days,
  rows,
  hv,
  health,
  onPick,
  toast,
}: {
  lead?: ReactNode
  tools?: ReactNode
  /** the runs of the period; not there yet: every part of the page stands in its place, on its way */
  v?: View
  /** the period asked for */
  days: number
  rows: Row[]
  hv?: HealthView
  health: Map<string, HealthRow>
  onPick: (n: string) => void
  toast: Toast
}) {
  // kept on the server: written in the background, there when you come back
  const kept = useApi<Kept<Suggest>>('/skills/advice', { refetchInterval: (q) => (q.state.data?.busy ? 3000 : false) })
  const ai = kept.data?.result,
    asking = !!kept.data?.busy
  useEffect(() => {
    if (kept.data?.error) toast(kept.data.error, 'error')
  }, [kept.data?.error])
  const suggest = useAct(() => api('/skills/suggest', { days: v?.days }), { onDone: () => refresh('/skills/advice') })

  // one health number: the mean of the skills' six-score overall (join.ts healthOf), over every skill checked
  const checked = [...health.values()].filter((h) => h.score && !h.removed)
  const score = healthOf(checked)
  const bands = (['ok', 'wait', 'fail'] as const).map(
    (k) => [k, checked.filter((h) => band(h.score!.overall) === k).length] as const,
  )
  const tokens = tokensNowAndAfter(v?.skills ?? [], health)
  return (
    <Page
      head={
        <PageHead
          lead={lead}
          tools={
            <>
              <CheckUpdates hv={hv} toast={toast} />
              {tools}
            </>
          }
          name="Overview"
        />
      }
      rows="sk-over h-full"
    >
      <Grid cols={3} gap={0} className="card divide-x divide-line">
        <Kpi
          loading={!v}
          label="Runs"
          value={v?.runs}
          sub={v && `${v.days} days · ${v.skills.length} of ${rows.length} skills ran`}
        />
        <Kpi loading={!hv} label="Health" value={score ?? '–'} sub={hv ? `${checked.length} skills checked` : '\u00a0'}>
          <span className="flex h-1.5 overflow-hidden rounded-full bg-fill">
            {bands.map(
              ([k, n]) =>
                n > 0 && (
                  <Tip key={k} text={`${BAND_LABEL[k]}: ${n}`} className="contents">
                    <span
                      className={`${k === 'ok' ? 'bg-ok' : k === 'wait' ? 'bg-wait' : 'bg-fail'} border-r-2 border-surface-1 last:border-r-0`}
                      style={{ width: `${(n / checked.length) * 100}%` }}
                    />
                  </Tip>
                ),
            )}
          </span>
        </Kpi>
        <Kpi
          loading={!v}
          label={
            <Tip text={`Tokens a load × runs, over the period. ${TOKENS_A_LOAD}`}>
              <span>Tokens loading skills</span>
            </Tip>
          }
          value={tok(tokens.now)}
          sub={
            tokens.after < tokens.now ? `${tok(tokens.after)} with the waiting changes` : 'their files, on every run'
          }
        />
      </Grid>
      {/* the four lists take the room the window leaves (data-fit): each shows the rows that fit, "N more" the rest */}
      <Grid data-fit="" gap={4} mid={2} ultra={4} className="sk-lists min-h-0">
        <WaitsOnYou
          hv={hv}
          health={health}
          advice={v?.advice ?? []}
          drafted={ai?.suggestions}
          onPick={onPick}
          draft={
            <Button
              variant="ghost"
              size="sm"
              icon={Sparkles}
              act={suggest}
              busy={asking || suggest.pending}
              tip="A small model reads your messages to the agents and drafts skills or changes. A few cents."
            >
              <Swap on={asking} alt="Drafting">
                Draft
              </Swap>
            </Button>
          }
        />
        <Weakest hv={hv} health={health} onPick={onPick} />
        <TokenShare rows={v?.skills} onPick={onPick} />
        <BiggestSavings hv={hv} health={health} onPick={onPick} />
      </Grid>
      <DayChart perDay={v?.perDay} days={v?.days ?? days} label="Runs with a skill, per day" height={96} />
    </Page>
  )
}

/**
 * A skill's use over the period: its runs, cost and tokens a load, how its runs went, its days. `r` not there yet (the
 * skill was opened by its link and the list is still being read): its rows on their way.
 */
function Usage({ r, h, days = 30 }: { r?: Row; h?: HealthRow; days?: number }) {
  const [early, late] = r ? halves(r.perDay, days) : [0, 0]
  return (
    <section className="card">
      <SectionLabel>Usage</SectionLabel>
      {/* its three numbers on their way, in their own shape (only the state shown takes room: whether bars and a chart
          come under them, only the answer knows) */}
      <Slot
        hold={false}
        state={r ? 'ready' : 'loading'}
        loading={
          <Grid cols={3} gap={0} className="divide-x divide-line">
            {['Runs', 'Cost', 'Tokens a load'].map((l) => (
              <Kpi key={l} loading label={l} value="" />
            ))}
          </Grid>
        }
      >
        {r && (
          <>
            <Grid cols={3} gap={0} className="divide-x divide-line">
              <Kpi
                label="Runs"
                value={r.runs}
                sub={
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    <span className="whitespace-nowrap">
                      {early} → {late}
                    </span>
                    <Trend now={late} before={early} />
                  </span>
                }
              />
              <Kpi
                label="Cost"
                value={`$${r.costUsd.toFixed(2)}`}
                sub={r.runs ? `$${(r.costUsd / r.runs).toFixed(2)} a run` : 'no runs'}
              />
              <Kpi
                label={
                  <Tip text={TOKENS_A_LOAD}>
                    <span>Tokens a load</span>
                  </Tip>
                }
                value={tok(h?.tokens ?? r.tokens)}
                sub={
                  waits(h)
                    ? `→ ${tok(h!.proposal!.tokensAfter)} with the change`
                    : r.tokens && r.runs
                      ? `${tok(r.tokens * r.runs)} over its runs`
                      : ' '
                }
              />
            </Grid>
            {r.runs > 0 && (
              <Stack as="ul" gap={1} className="pt-2">
                {parts(r).map((p) => (
                  <li key={p.label} className="sk-part grid h-ctl-sm items-center gap-3 text-small">
                    <span className="truncate text-fg-2">{p.label}</span>
                    <span className="relative h-1.5 rounded-full bg-fill">
                      <span
                        className={`absolute inset-y-0 left-0 rounded-full ${p.v >= 0.85 ? 'bg-ok' : p.v >= 0.7 ? 'bg-wait' : 'bg-fail'}`}
                        style={{ width: `${Math.max(2, p.v * 100)}%` }}
                      />
                    </span>
                    <Tip text={p.note} className="justify-self-end">
                      <span className="nums text-right text-fg-1">{pct(p.v)}</span>
                    </Tip>
                  </li>
                ))}
              </Stack>
            )}
            {r.runs > 0 && <DayChart bare perDay={r.perDay} days={days} label="Runs per day" height={64} />}
          </>
        )}
      </Slot>
    </section>
  )
}

/** One skill: its numbers against the period before, why it scores as it does, and what to change or cut. */
function Detail({
  lead,
  tools,
  r,
  days,
  toast,
  onRemoved,
  owner,
  joined,
  feature,
  h,
  onChange,
}: {
  r: Row
  /** opens the change across skills it is part of */
  onChange?: (c: { id: string }) => void
  /** its health row, when a check read it */
  h?: HealthRow
  days: number
  toast: Toast
  onRemoved: () => void
  owner: Owner
  joined: Role[]
  feature?: string
  lead?: ReactNode
  tools?: ReactNode
}) {
  const own = (o: Owner, undo = true): Promise<void> =>
    api('/roles/skill', { name: r.name, owner: o }).then(
      () => {
        refresh('/roles')
        toast(
          o === 'shared' ? 'Shared with every role' : `Now only ${ROLES[o].label}'s`,
          'ok',
          undo ? { undo: () => void own(owner, false) } : undefined,
        )
      },
      (e: Error) => toast(e.message, 'error'),
    )
  // kept on the server: written in the background (a minute or two), there when you come back
  const kept = useApi<Kept<Improve>>(`/skills/advice?name=${encodeURIComponent(r.name)}`, {
    refetchInterval: (q) => (q.state.data?.busy ? 3000 : false),
  })
  const imp = kept.data?.result,
    asking = !!kept.data?.busy
  useEffect(() => {
    if (kept.data?.error) toast(kept.data.error, 'error')
  }, [kept.data?.error])
  const improve = useAct(() => api('/skills/improve', { name: r.name, days }), {
    onDone: () => refresh('/skills/advice'),
  })
  const remove = () => {
    api('/skills/remove', { name: r.name }).then(
      (x: { said: string }) => {
        toast(x.said)
        onRemoved()
      },
      (e: Error) => toast(e.message, 'error'),
    )
  }
  const canRemove = r.source !== 'plugin' && r.mode !== 'off'
  const removeNx = canRemove ? (
    // (the head's one action keeps its words: what is beside it gives way)
    <Confirm
      variant="ghost"
      icon={Trash2}
      confirm="Confirm"
      onConfirm={remove}
      className="shrink-0 data-armed:text-fail-text"
    >
      {r.source === 'company' ? 'Turn off here' : 'Remove'}
    </Confirm>
  ) : undefined
  const improveCard = r.others ? (
    <p className="card p-4 text-small text-fg-3">Someone else’s skill: used as it is, never analysed.</p>
  ) : (
    <Stack gap={3} className="card p-4">
      <Cluster gap={3}>
        <div className="min-w-60 flex-1">
          <p className="text-body font-medium text-fg-1">What to change</p>
          <p className="text-small text-fg-3">
            A model reads the skill, how its runs went and what you told the agents in them: edits for the goal, and how
            to spend fewer tokens.
          </p>
        </div>
        <Btn variant={imp ? 'quiet' : 'primary'} act={improve} busy={asking || improve.pending} icon={Wand}>
          {asking ? 'Reading… you can leave' : imp ? 'Again' : 'Suggest improvements'}
        </Btn>
      </Cluster>
      {imp && (
        <Stack gap={3} className="border-t border-line pt-3">
          <p className="text-small text-fg-1">
            <b className="font-semibold">
              {imp.verdict === 'keep' ? 'Keep it' : imp.verdict === 'change' ? 'Change it' : 'Remove it'}.
            </b>{' '}
            {imp.why}
          </p>
          {imp.changes.map((c, i) => (
            <div key={i}>
              <p className="text-small font-medium text-fg-1">{c.title}</p>
              <p className="text-small text-fg-3">{c.why}</p>
              <div className="mt-1 flex items-start gap-2 rounded-ctl bg-hover px-3 py-2">
                <p className="min-w-0 flex-1 whitespace-pre-wrap text-small text-fg-1">{c.edit}</p>
                <Button
                  variant={'ghost'}
                  size="sm"
                  onClick={() => navigator.clipboard.writeText(c.edit).then(() => toast('Copied'))}
                  className="shrink-0"
                >
                  Copy
                </Button>
              </div>
            </div>
          ))}
          <div className="rounded-ctl bg-accent-soft px-3 py-2 text-small text-fg-1">
            <b className="font-semibold">Tokens:</b> {tok(imp.tokensNow)} → {tok(imp.tokensNew ?? imp.tokens.after)} a
            load. {imp.tokens.how}
          </div>
          {imp.rewrite && (
            // the new look of the skill, whole: copy it and paste it over the old file
            <div className="rounded-ctl ring-1 ring-line">
              <Cluster gap={2} className="px-3 py-2">
                <span className="min-w-0 flex-1 text-small">
                  <b className="font-semibold text-fg-1">The new skill</b>{' '}
                  <span className="text-fg-3">
                    · {tok(imp.tokensNew)} tokens{imp.file ? ` · paste it over ${imp.file}` : ''}
                  </span>
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  icon={Copy}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(imp.rewrite)
                      .then(() => toast(`Copied${imp.file ? `: paste it over ${imp.file}` : ''}`))
                  }
                >
                  Copy the new skill
                </Button>
              </Cluster>
              <details className="group/rw border-t border-line">
                <summary className="cursor-pointer list-none px-3 py-2 text-small text-fg-3 hover:text-fg-1">
                  Show it
                </summary>
                <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap px-3 pb-3 font-mono text-meta text-fg-2">
                  {imp.rewrite}
                </pre>
              </details>
            </div>
          )}
          {imp.newSkills?.map((n) => (
            // a part the rewrite moves out: its whole file, to save next to the others before using the rewrite
            <div key={n.name} className="rounded-ctl ring-1 ring-line">
              <Cluster gap={2} className="px-3 py-2">
                <span className="min-w-0 flex-1 text-small">
                  <b className="font-semibold text-fg-1">
                    New skill <span className="">{n.name}</span>
                  </b>{' '}
                  <span className="text-fg-3">
                    · {tok(Math.round(n.content.length / 4))} tokens · save it as ~/.claude/skills/{n.name}/SKILL.md
                  </span>
                  <span className="block text-fg-3">{n.why}</span>
                </span>
                <Button
                  variant="quiet"
                  size="sm"
                  icon={Copy}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(n.content)
                      .then(() => toast(`Copied: save it as ~/.claude/skills/${n.name}/SKILL.md`))
                  }
                >
                  Copy {n.name}
                </Button>
              </Cluster>
              <details className="border-t border-line">
                <summary className="cursor-pointer list-none px-3 py-2 text-small text-fg-3 hover:text-fg-1">
                  Show it
                </summary>
                <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap px-3 pb-3 font-mono text-meta text-fg-2">
                  {n.content}
                </pre>
              </details>
            </div>
          ))}
          <p className="text-meta text-fg-4">
            Written {ago(imp.at)} over {imp.days} days · from {imp.from} of your messages · ${imp.costUsd.toFixed(3)}
          </p>
        </Stack>
      )}
    </Stack>
  )
  // one page for the skill. Health (radar and reasons) beside its use, then the change waiting, the
  // findings and the versions; a skill no check reads (an organization's) keeps the model's suggestions instead
  const hd = useSkillHealth(h?.key)
  // the change across skills it is part of: the skill's own answer once it is read, the list of changes until then (so the
  // head is whole from the first frame)
  const changes = useChanges()
  const part = hd.data
    ? hd.data.change
    : changes.data?.changes.find(
        (c) => c.status !== 'drafting' && !!h && c.sources.includes(h.place) && c.skills.some((s) => s.name === r.name),
      )
  // where it really comes from: the source the health check read it in (its repository, as renamed), else its kind
  const hvq = useApi<HealthView>(h ? '/skills/health' : undefined)
  const where = hvq.data?.places.find((p) => p.key === h?.place)?.label
  const nextBody = (
    <>
      <SkillColumns
        d={hd.data}
        health={!!h}
        yours={h?.yours ?? true}
        removed={h?.removed}
        versions={h?.versions}
        findings={h && h.counts.high + h.counts.medium + h.counts.low}
        usage={<Usage r={r} h={h} days={days} />}
        improve={!h && improveCard}
      />
    </>
  )
  return (
    <Page
      skill
      head={
        <PageHead
          fit
          lead={lead}
          name={<h1 className="type-title truncate">{r.name}</h1>}
          sub={
            <>
              {where ? `${where}${h?.command ? ' · command' : ''}` : SOURCE[r.source]}
              {r.mode === 'off' ? ' · turned off here' : ''}
              {feature ? ` · Concierge runs it for ${feature}` : ''}
              {r.lastAt
                ? ` · last used ${new Date(r.lastAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                : ' · no run loaded it in this period'}
            </>
          }
          tools={
            // (one line that gives way: the chip's long words and the choice are cut before the title is gone)
            <Cluster gap={3} wrap={false} className="empty:hidden">
              {/* ONE chip says what is being reviewed, there from the first frame (the list knows both): the change across
                  skills this one is part of, else the change Concierge prepared for it alone */}
              {part && onChange ? (
                <Chip
                  dot={part.stale ? 'wait' : 'accent'}
                  onClick={() => onChange({ id: part.id })}
                  tip={hd.data?.change?.note ?? 'Open the change'}
                >
                  Part of change: {part.title}
                </Chip>
              ) : (
                waits(h) && (
                  <Chip
                    dot="accent"
                    tip="Concierge prepared a change to this skill. Health shows it now and with the change"
                    onClick={() =>
                      document
                        .querySelector('[data-sk-change]')
                        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                    }
                  >
                    Reviewing a change
                  </Chip>
                )
              )}
              {h?.local && <MoveInto name={r.name} skillKey={h.key} toast={toast} />}
              {joined.length > 1 && (
                <Select<Owner>
                  size="sm"
                  label="Belongs to"
                  value={owner}
                  onChange={(o) => o !== owner && own(o)}
                  options={([...new Set([...joined, owner]), 'shared'] as Owner[])
                    .filter((o, i, a) => a.indexOf(o) === i)
                    .map((o) => ({
                      value: o,
                      label: o === 'shared' ? 'Every role' : `${ROLES[o].label} only`,
                      short: `Belongs to: ${o === 'shared' ? 'every role' : `${ROLES[o].label} only`}`,
                    }))}
                />
              )}
              {tools}
            </Cluster>
          }
          primary={removeNx}
        />
      }
    >
      {nextBody}
    </Page>
  )
}

/**
 * Check for updates: every skill source fetched now (the ten-minute fetch, at once) and checked again. The button turns
 * busy while it runs, even across a reload (the view's `update`); what it changed comes as a toast and stays in its tip.
 */
function CheckUpdates({ hv, toast }: { hv?: HealthView; toast: Toast }) {
  const run = hv?.update
  const act = useHealthAct('update', {})
  const running = !!run?.running || act.pending
  const was = useRef(running)
  useEffect(() => {
    if (was.current && !running && run && !run.running)
      toast(
        run.error
          ? `Check for updates failed: ${run.error}`
          : run.changes.length
            ? run.changes.slice(0, 4).join(' · ') + (run.changes.length > 4 ? ` · ${run.changes.length - 4} more` : '')
            : 'Skills: no changes',
        run.error ? 'error' : undefined,
      )
    was.current = running
  }, [running, run])
  const last =
    run && !run.running
      ? run.error
        ? `Last check failed ${ago(run.at)}: ${run.error}.`
        : `Last checked ${ago(run.at)}: ${run.changes.length ? run.changes.join(', ') : 'no changes'}.`
      : 'Fetch every skill source now and check what changed.'
  // each source's last sync (the ten-minute fetch or this button): when, and what came and went
  const synced = (hv?.places ?? [])
    .filter((p) => p.sync)
    .map(
      (p) =>
        `${p.label}: ${p.sync!.error ? `failed ${ago(p.sync!.at)} (${p.sync!.error})` : `synced ${ago(p.sync!.at)}${p.sync!.changes.length ? `, ${p.sync!.changes.join(', ')}` : ''}`}.`,
    )
  const gone = hv?.gone?.length ? [`Removed upstream (history kept): ${hv.gone.map((g) => g.name).join(', ')}.`] : []
  const said = [last, ...synced, ...gone].join(' ')
  return (
    <Button variant="ghost" size="sm" icon={RefreshCw} act={act} busy={running} busyText="Checking" tip={said}>
      Check for updates
    </Button>
  )
}

/** A group of the list: a source by its name, a plugin by its name; Other's fold, closed at first. */
function GroupHead({
  name,
  n,
  fold,
  onFold,
  place,
  selected,
  onSelect,
}: {
  name: string
  n: number
  fold?: boolean
  onFold: () => void
  place?: { key: string; url?: string } // a source: its name is yours to give (Personal, Work)
  selected?: { key: string }
  onSelect: (s: { key: string; name: string }) => void // a source: the chat box talks to it
}) {
  const url = place?.url
  const on = !!place && selected?.key === place.key
  const [naming, setNaming] = useState(false)
  const rename = useAct((to: string) =>
    api('/skills/health/name', { url, name: to }).then((r: { error?: string }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/health')
    }),
  )
  const save = (to: string) => {
    setNaming(false)
    if (url && to.trim() !== name) void rename.run(to)
  }
  if (url && naming)
    return (
      <div className="flex h-ctl-sm items-center px-5 pt-2">
        <input
          autoFocus
          defaultValue={name}
          aria-label="The source's name"
          placeholder="A name, like Personal or Work"
          onBlur={(e) => save(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save(e.currentTarget.value)
            if (e.key === 'Escape') setNaming(false)
          }}
          className="field h-ctl-sm w-full"
        />
      </div>
    )
  // one line like a stack's in the lists (shell.css lstack-head): its mark, its name, how many, and the arrow that says
  // it opens; its skills sit under it on the same hairline rail
  const body = (Icon: typeof FolderGit2) => (
    <>
      <Icon aria-hidden />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="nums text-fg-4">{n}</span>
      {fold !== undefined ? (
        <ChevronRight aria-hidden className={`text-fg-4 transition-transform ${fold ? '' : 'rotate-90'}`} />
      ) : (
        place && <ChevronRight aria-hidden className="lstack-go text-fg-4" />
      )}
    </>
  )
  if (url && place)
    return (
      <Tip
        text={
          on
            ? 'The chat box talks to this source. Click again to name it (Personal, Work)'
            : 'Talk to this source in the chat box: a change across its skills, a sync'
        }
      >
        <Button
          variant="hit"
          aria-current={on || undefined}
          onClick={() => (on ? setNaming(true) : onSelect({ key: place.key, name }))}
          className={`lstack-head ${on ? 'sel-row' : ''}`}
        >
          {body(FolderGit2)}
        </Button>
      </Tip>
    )
  return fold === undefined ? (
    <div className="lstack-head">{body(Layers)}</div>
  ) : (
    <Button variant="hit" onClick={onFold} aria-expanded={!fold} className="lstack-head">
      {body(Layers)}
    </Button>
  )
}

/** Rows in runs of the same group, in the order they come. */
function groupsOf<T>(rows: T[], of: (r: T) => string): { group: string; items: T[] }[] {
  const out: { group: string; items: T[] }[] = []
  for (const r of rows) {
    const g = of(r)
    if (out.at(-1)?.group === g) out.at(-1)!.items.push(r)
    else out.push({ group: g, items: [r] })
  }
  return out
}

/**
 * Move a skill of yours that no repository has into a source you own: no source is picked for you (the one this
 * skill or its prefix went to last is first), or add a source by its git link. A pull request there; your file stays.
 */
function MoveInto({ name, skillKey, toast }: { name: string; skillKey: string; toast: Toast }) {
  const homes = useApi<{ url: string; label: string; last: boolean }[]>(
    `/skills/health/homes?name=${encodeURIComponent(name)}`,
  )
  const act = useAct((url: string, label: string) =>
    api('/skills/health/move', { key: skillKey, url }).then((r: { error?: string; result?: { pr?: string } }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/health')
      toast(`${name} is on its way into ${label}${r.result?.pr ? `: ${r.result.pr}` : ''}`)
    }),
  )
  useEffect(() => {
    if (act.error) toast(act.error, 'error')
  }, [act.error])
  const move = (url: string, label: string) => void act.run(url, label)
  return (
    <Menu
      variant="ghost"
      size="sm"
      items={[
        { heading: 'Move into a source of yours' },
        ...(homes.data ?? []).map((h) => ({
          id: h.url,
          label: h.label,
          hint: h.last ? `where ${name.split('-')[0]}-… went last` : undefined,
          onSelect: () => move(h.url, h.label),
        })),
        { separator: true as const },
        {
          id: 'add',
          label: 'Add a source…',
          hint: 'by its git link',
          onSelect: () => {
            const url = window.prompt('The git link of a skills repository of yours')?.trim()
            if (url) move(url, url.replace(/^https?:\/\/(www\.)?github\.com\//, ''))
          },
        },
      ]}
    >
      Move into…
    </Menu>
  )
}
