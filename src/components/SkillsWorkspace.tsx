// The Skills workspace: your skills and the company's, how much each is used and how well it works, what is trending,
// and what to change, always weighing the goal against the cost (its runs, and the tokens it takes to load). Read from
// /skills/view (server/skills.ts); changes are proposed by a model on demand, and nothing changes until you act.
import { Swap } from '../design/Swap.tsx'
import { Tip } from '../design/Tip.tsx'
import { Empty } from '../design/Empty.tsx'
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Copy,
  Minus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand,
  Workflow,
} from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Advice, Installed, SkillRow, Source, Verdict } from '../../server/skills.ts'
import { api, designNow } from '../lib.ts'
import type { Say } from '../toast.ts'
import { BESIDE, LIST_W, PageHead, useBoxWidth, useRowKeys } from '../next/kit/PageHead.tsx'
import { refresh, useApi } from '../query.ts'
import { ROLES, useRole, type Role, type RolesView } from '../role.ts'
import { SkeletonBox } from '../design/Skeleton.tsx'
import { Tabs } from './Tabs.tsx'
import { ArmLabel, useArm } from '../arm.tsx'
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

type Row = SkillRow & { before: number; source: Source; tokens?: number; mode?: string }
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
type Scope = 'all' | 'mine' | 'company' | 'others'
type Sort = 'used' | 'trending' | 'work' | 'score' | 'tokens'

const SOURCE: Record<Source, string> = {
  mine: 'Yours',
  company: 'Organization',
  source: 'Skill source',
  plugin: 'Plugin',
}
const VERDICT: Record<Verdict, { label: string; dot: string; text: string; soft: string }> = {
  good: { label: 'Healthy', dot: 'bg-ok', text: 'text-ok-text', soft: 'bg-ok/12' },
  watch: { label: 'Watch', dot: 'bg-wait', text: 'text-wait-text', soft: 'bg-wait/14' },
  fix: { label: 'Needs work', dot: 'bg-fail', text: 'text-fail-text', soft: 'bg-fail/12' },
  few: { label: 'Too few runs', dot: 'bg-fg-4', text: 'text-fg-3', soft: 'bg-hover' },
}
const ADVICE: Record<Advice['kind'], { label: string; cls: string }> = {
  new: { label: 'New', cls: 'bg-accent-soft text-accent-text' },
  modify: { label: 'Change', cls: 'bg-wait/14 text-wait-text' },
  remove: { label: 'Remove', cls: 'bg-hover text-fg-2' },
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
  perDay: Record<string, number>
  days: number
  label: string
  height?: number
  /** inside a section of its own: no card around it */
  bare?: boolean
}) {
  const ds = dayList(days),
    max = Math.max(1, ...ds.map((d) => perDay[d] ?? 0))
  const [at, setAt] = useState<number>()
  const [ref, W] = useWidth()
  const H = height,
    gap = 2,
    bw = Math.max(1, W / ds.length - gap)
  const shown = at != null ? ds[at] : undefined
  return (
    <figure className={bare ? 'pt-3' : 'card p-4'}>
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
          <text x={W} y="9" textAnchor="end" className="fill-fg-4 text-micro tabular-nums">
            {max} a day
          </text>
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

/** Usage against health: where each skill stands, so what to fix first jumps out (busy and struggling). */
function Matrix({ rows, onPick }: { rows: Row[]; onPick: (n: string) => void }) {
  const judged = rows.filter((r) => r.runs >= 3)
  const [hover, setHover] = useState<string>()
  const [ref, W] = useWidth()
  if (judged.length < 2) return null
  const H = 240,
    P = { l: 30, r: 16, t: 14, b: 26 }
  // the score scale fits the skills (a set that all score in the 90s would sit on one line of a 0-100 scale), the
  // healthy line at 80 always in view
  const lo = Math.max(0, Math.min(70, Math.floor((Math.min(...judged.map((r) => r.score)) - 5) / 10) * 10))
  const maxRuns = Math.max(...judged.map((r) => r.runs))
  const x = (runs: number) => P.l + (Math.log10(runs) / Math.log10(Math.max(10, maxRuns))) * (W - P.l - P.r)
  const y = (score: number) => P.t + (1 - (score - lo) / (100 - lo)) * (H - P.t - P.b)
  const busy = [...judged].sort((a, b) => a.runs - b.runs)[Math.floor(judged.length / 2)].runs // the median: busier than most to its right
  // direct labels for the busiest and the struggling, each kept only where it collides with none placed before it,
  // and on the left of its dot near the right edge
  const placed: { x: number; y: number; w: number }[] = []
  const labels = new Map<string, { x: number; anchor: 'start' | 'end' }>()
  for (const r of [...judged.filter((r) => r.verdict === 'fix'), ...[...judged].sort((a, b) => b.runs - a.runs)].slice(
    0,
    8,
  )) {
    if (labels.has(r.name)) continue
    const w = r.name.length * 6.2,
      cx = x(r.runs),
      cy = y(r.score),
      left = cx + 8 + w > W - P.r
    const lx = left ? cx - 8 - w : cx + 8
    if (lx < P.l || placed.some((p) => Math.abs(p.y - cy) < 13 && lx < p.x + p.w && lx + w > p.x)) continue
    placed.push({ x: lx, y: cy, w })
    labels.set(r.name, { x: left ? cx - 8 : cx + 8, anchor: left ? 'end' : 'start' })
  }
  const h = judged.find((r) => r.name === hover)
  const quad = (tx: number, ty: number, t: string, anchor: 'start' | 'end') => (
    <text
      x={tx}
      y={ty}
      textAnchor={anchor}
      className="fill-fg-4 text-[9.5px] font-semibold uppercase tracking-[0.08em]"
    >
      {t}
    </text>
  )
  return (
    <figure className="card p-4">
      <figcaption className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="ml-auto flex items-center gap-3 text-meta text-fg-3">
          {(['good', 'watch', 'fix'] as const).map((v) => (
            <span key={v} className="inline-flex items-center gap-1">
              <span className={`size-2 rounded-full ${VERDICT[v].dot}`} />
              {VERDICT[v].label}
            </span>
          ))}
        </span>
      </figcaption>
      <div className="relative">
        <div ref={ref}>
          <svg width={W} height={H} className="block" role="img" aria-label="Skills by runs and score">
            <rect
              x={x(busy)}
              y={y(80)}
              width={W - P.r - x(busy)}
              height={y(lo) - y(80)}
              fill="var(--st-fail)"
              opacity="0.05"
            />
            <line x1={P.l} x2={W - P.r} y1={y(80)} y2={y(80)} stroke="var(--line-strong)" strokeDasharray="3 4" />
            <line x1={x(busy)} x2={x(busy)} y1={P.t} y2={H - P.b} stroke="var(--line-strong)" strokeDasharray="3 4" />
            <line x1={P.l} x2={W - P.r} y1={H - P.b + 0.5} y2={H - P.b + 0.5} stroke="var(--line)" />
            {[lo, 80, 100].map((v) => (
              <text key={v} x={P.l - 6} y={y(v) + 3} textAnchor="end" className="fill-fg-4 text-micro tabular-nums">
                {v}
              </text>
            ))}
            {[1, 10, 100, 1000]
              .filter((v) => v <= Math.max(10, maxRuns))
              .map((v) => (
                <text key={v} x={x(v)} y={H - 8} textAnchor="middle" className="fill-fg-4 text-micro tabular-nums">
                  {v}
                </text>
              ))}
            <text x={W - P.r} y={H - 8} textAnchor="end" className="fill-fg-4 text-micro">
              runs →
            </text>
            {quad(W - P.r - 4, P.t + 12, 'Carries the work', 'end')}
            {quad(W - P.r - 4, H - P.b - 6, 'Fix first', 'end')}
            {quad(P.l + 6, P.t + 12, 'Healthy, rarely used', 'start')}
            {quad(P.l + 6, H - P.b - 6, 'Rarely used, struggling', 'start')}
            {judged.map((r) => (
              <g
                key={r.name}
                role="button"
                tabIndex={0}
                aria-label={`${r.name}: ${r.runs} runs, score ${Math.round(r.score)}`}
                className="cursor-pointer outline-none focus-visible:[&>circle:nth-of-type(2)]:stroke-accent"
                onMouseEnter={() => setHover(r.name)}
                onMouseLeave={() => setHover(undefined)}
                onFocus={() => setHover(r.name)}
                onBlur={() => setHover(undefined)}
                onClick={() => onPick(r.name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onPick(r.name)
                  }
                }}
              >
                <circle cx={x(r.runs)} cy={y(r.score)} r="12" fill="transparent" />
                <circle
                  cx={x(r.runs)}
                  cy={y(r.score)}
                  r={hover === r.name ? 6 : 4.5}
                  stroke="var(--surface-1)"
                  strokeWidth="2"
                  fill={
                    r.verdict === 'good' ? 'var(--st-ok)' : r.verdict === 'watch' ? 'var(--st-wait)' : 'var(--st-fail)'
                  }
                />
                {labels.has(r.name) && hover !== r.name && (
                  <text
                    x={labels.get(r.name)!.x}
                    y={y(r.score) + 3}
                    textAnchor={labels.get(r.name)!.anchor}
                    className="pointer-events-none fill-fg-2 font-mono text-micro"
                  >
                    {r.name}
                  </text>
                )}
              </g>
            ))}
          </svg>
        </div>
        {h && (
          <div
            className="pointer-events-none absolute z-10 w-56 rounded-ctl bg-surface-2 px-3 py-2 text-meta shadow-e2 ring-1 ring-line"
            style={{
              left: `${Math.min(70, (x(h.runs) / W) * 100)}%`,
              top: `${Math.max(0, (y(h.score) / H) * 100 - 6)}%`,
              transform: 'translate(12px, -100%)',
            }}
          >
            <div className="truncate font-mono text-small text-fg-1">{h.name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-fg-2">
              <span className={`size-2 rounded-full ${VERDICT[h.verdict].dot}`} />
              {VERDICT[h.verdict].label} · score {h.score}
            </div>
            <div className="text-fg-3 tabular-nums">
              {h.runs} runs · {tok(h.tokens)} tokens a load
            </div>
            {h.reasons[0] && <div className="mt-1 text-fg-3">{h.reasons[0]}</div>}
          </div>
        )}
      </div>
    </figure>
  )
}

/** Where the tokens go: what loading each skill cost over its runs, the biggest first, as a share of all of it. */
function TokenShare({ rows, onPick, top = 7 }: { rows: Row[]; onPick: (n: string) => void; top?: number }) {
  const by = rows
    .map((r) => ({ r, n: (r.tokens ?? 0) * r.runs }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
  const all = by.reduce((t, x) => t + x.n, 0)
  if (designNow() === 'next')
    // the Overview's third list: the same section as "Waits on you" and "Weakest" (its label on their baseline), its rows
    // one row high, as many as the room holds
    return (
      <section className="card sk-list">
        <SectionLabel>
          <Tip text="Tokens a load × runs: what loading each skill's files cost over the period, as a share of all of it">
            <span>Where the tokens go</span>
          </Tip>
        </SectionLabel>
        {!all ? (
          <Empty quiet title="No skill loaded in this period" />
        ) : (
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
        )}
      </section>
    )
  if (!all) return null
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-baseline gap-2">
        <span className="whitespace-nowrap text-small font-medium text-fg-1">Where the tokens go</span>
      </div>
      <ul className="space-y-1.5">
        {by.slice(0, top).map(({ r, n }) => (
          <li key={r.name}>
            <Button
              variant="bare"
              onClick={() => onPick(r.name)}
              className="group grid w-full grid-cols-[minmax(0,14rem)_minmax(3rem,1fr)_2.75rem] items-center gap-3 text-left"
            >
              <span className="truncate font-mono text-small text-fg-2 group-hover:text-fg-1">{r.name}</span>
              <span className="h-2 rounded-full bg-fill">
                <span
                  className="block h-2 rounded-full bg-accent"
                  style={{ width: `${Math.max(2, (n / by[0].n) * 100)}%` }}
                />
              </span>
              <span className="text-right text-meta tabular-nums text-fg-3">{pct(n / all)}</span>
            </Button>
          </li>
        ))}
      </ul>
      {by.length > top && (
        <p className="mt-2 text-meta text-fg-4">
          and {by.length - top} more, {pct(by.slice(top).reduce((t, x) => t + x.n, 0) / all)} together
        </p>
      )}
    </section>
  )
}

/** A part of the Overview kept shut until you ask for it; shut or open is remembered in this browser. */
function Fold({ id, name, note, children }: { id: string; name: string; note: string; children: React.ReactNode }) {
  const key = `skills:open:${id}`
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  const flip = () => {
    setOpen(!open)
    try {
      localStorage.setItem(key, open ? '0' : '1')
    } catch {
      /* private window */
    }
  }
  return (
    <>
      <div className="card">
        <Button
          variant="ghost"
          onClick={flip}
          aria-expanded={open}
          className={`flex w-full items-baseline justify-start gap-2 !py-3 text-left ${designNow() === 'next' ? '!px-0' : '!px-4'}`}
        >
          <span className="text-small font-medium text-fg-1">{name}</span>
          <span className="min-w-0 flex-1 truncate text-meta text-fg-3">{note}</span>
          <span className="shrink-0 text-meta text-fg-3">{open ? 'Hide' : 'Show'}</span>
        </Button>
      </div>
      {open && children}
    </>
  )
}

const Kpi = ({
  label,
  value,
  sub,
  children,
}: {
  label: React.ReactNode
  value: React.ReactNode
  sub?: React.ReactNode
  children?: React.ReactNode
}) => (
  <div className="flex min-w-0 flex-col gap-1 px-4 py-3">
    <span className="label text-fg-4">{label}</span>
    <span className="text-display font-semibold tabular-nums tracking-tight text-fg-1">{value}</span>
    {sub && <span className="text-meta text-fg-3">{sub}</span>}
    {children}
  </div>
)

// whose a skill is: the role you work as sees its own and the shared ones, and changes only those; another role's skills
// it can use, and read here under "Others"
const OWNER_LABEL = (o?: Owner) => (!o || o === 'shared' ? 'Shared' : ROLES[o].label)
export function SkillsWorkspace({ toast }: { toast: Toast }) {
  const role = useRole()
  const roles = useApi<RolesView>('/roles', { staleTime: 60_000 })
  const owner = (name: string): Owner => roles.data?.owners[name] ?? 'developer'
  const mineHere = (name: string) => {
    const o = owner(name)
    return o === 'shared' || o === role
  }
  const [days, setDays] = useState(30)
  // cached per period: the counting reads every run's log, so coming back shows the last answer while it refreshes
  const q = useApi<View>(`/skills/view?days=${days}`, { staleTime: 5 * 60_000, placeholderData: (prev) => prev })
  // the skills Concierge itself runs (Settings → What each feature runs): in use, though no agent run loads them
  const method = useApi<{ features: { label: string; skill: string }[] }>('/method', { staleTime: 5 * 60_000 })
  const feature = useMemo(() => new Map((method.data?.features ?? []).map((f) => [f.skill, f.label])), [method.data])
  const v = q.data
  // the new design: each skill's health (its six scores, findings, pending change) beside its runs, in one list
  const hq = useApi<HealthView>(designNow() === 'next' ? '/skills/health' : undefined)
  const hv = hq.data
  const health = useMemo(
    () =>
      hv
        ? healthByName(hv, new Map((v?.installed ?? []).map((i) => [i.name, i.source])))
        : new Map<string, HealthRow>(),
    [hv, v],
  )
  const [scope, setScope] = useState<Scope>('all')
  // the new design: Yours (the sources you added, grouped by source, and yours on this machine only), Organization, Other
  const [tab, setTab] = useState<Tab>('yours')
  const [opened, setOpened] = useState<Set<string>>(new Set()) // Other's groups you opened (closed at first)
  const [sort, setSort] = useState<Sort>('used')
  const [sel, setSelState] = useState<string>()
  // the new design: the list is its own pane when the view is too narrow to hold it beside the skill
  const nx = designNow() === 'next'
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root, nx)
  const beside = !nx || width >= BESIDE
  // the new design: under 1280px of the view the list gives its room to the names (no sparkline), so two names never end alike
  const compact = nx && width < 1280
  const cols = compact ? { gridTemplateColumns: 'minmax(0,1fr) 2.5rem 2.25rem' } : undefined
  const [pane, setPane] = useState<'list' | 'detail'>('list')
  // the new design: the period belongs to what the charts show, so it sits in the open page's head; the list's own head holds it only when the list is alone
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
  const [source, setSource] = useState<{ key: string; name: string }>()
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
    nx,
  )
  const back =
    nx && !beside ? (
      <Button variant="ghost" size="sm" icon={ArrowLeft} label="All skills" onClick={() => setPane('list')} />
    ) : undefined
  // a change across skills open in the main pane (skillHealth/Change.tsx); one is started from the chat box (chat.ts)
  const [change, setChangeState] = useState<{ id: string }>()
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
    // the new design: the tab's skills, grouped (its source, its plugin), each group sorted below
    const placed = new Map(all.map((r) => [r.name, tabOf(r, health.get(r.name), hv?.places ?? [])]))
    // All is every skill you can use, whoever owns it; Mine and Org are your role's; Others another role's
    const scoped = all.filter((r) =>
      nx
        ? true
        : scope === 'all'
          ? true
          : scope === 'others'
            ? !mineHere(r.name)
            : mineHere(r.name) && (scope === 'company' ? r.source === 'company' : r.source !== 'company'),
    )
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
    const sorted = scoped.sort((a, b) => key[sort](b) - key[sort](a) || a.name.localeCompare(b.name))
    if (!nx) return { all: sorted, placed }
    const g = (r: Row) => placed.get(r.name)!
    return {
      all: sorted,
      placed,
      byTab: [...sorted].sort((a, b) => g(a).order - g(b).order || g(a).group.localeCompare(g(b).group)),
    }
  }, [v, scope, sort, days, role, roles.data, health, hv, nx])
  const placed = listed.placed
  const counts = { yours: 0, org: 0, other: 0 } as Record<Tab, number>
  for (const r of listed.all) if (nx) counts[placed.get(r.name)!.tab]++
  const rows = nx ? (listed.byTab ?? []).filter((r) => placed.get(r.name)!.tab === tab) : listed.all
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
  // a source: picked by a click on its name, dropped by Esc, a click on the list's empty room or the chip's General
  const pickSource = (s: { key: string; name: string }) => {
    setSelState(undefined)
    setChangeState(undefined)
    setSource(s)
  }
  const clearAll = () => {
    setSelState(undefined)
    setChangeState(undefined)
    setSource(undefined)
  }
  const open = change && changes.data?.changes.find((c) => c.id === change.id)
  useDockVerbs(
    nx
      ? skillsVerbs(
          {
            skill: !change && (beside || pane === 'detail') ? cur?.name : undefined,
            change: change && { id: change.id, status: open?.status ?? 'ready', title: open?.title },
            source,
          },
          say,
          sendChange,
          { sync: (key) => sync.run(key), clear: clearAll },
        )
      : undefined,
  )
  const watch = nx
    ? [...counted.health.values()].filter(waits).length + (counted.hv?.held.length ?? 0)
    : rows.filter((r) => r.runs >= 3 && r.verdict !== 'good').length

  return (
    <div ref={root} className={`flex h-full min-h-0 ${nx ? 'flat' : ''}`}>
      <aside
        style={nx && beside ? LIST_W : undefined}
        className={
          nx
            ? `flex shrink-0 flex-col border-r border-line ${beside ? '' : pane === 'list' ? 'w-full' : 'hidden'}`
            : 'flex w-full shrink-0 flex-col border-r border-line md:w-[360px]'
        }
      >
        {nx && (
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
        )}
        <div className={`space-y-2.5 pb-2 ${nx ? 'px-5' : 'px-4 pt-4'}`}>
          {!nx && (
            <div className="flex items-center gap-2">
              <Button
                variant="bare"
                onClick={() => setSel(undefined)}
                className="text-title font-semibold tracking-tight"
              >
                Skills
              </Button>
              <span className="ml-auto">
                <Tabs
                  size="sm"
                  label="Period"
                  value={String(days)}
                  onChange={(d) => setDays(Number(d))}
                  options={['7', '30', '90'].map((d) => ({ id: d, label: `${d}d` }))}
                />
              </span>
            </div>
          )}
          {nx ? (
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
          ) : (
            <Tabs
              as="tab"
              size="sm"
              full
              label="Skills to show"
              value={scope}
              onChange={setScope}
              options={(['all', 'mine', 'company', 'others'] as const).map((s) => ({
                id: s,
                title:
                  s === 'others'
                    ? "Other roles' skills: you can use them, not change them"
                    : s === 'all'
                      ? `Every skill you can use as ${ROLES[role].label}`
                      : undefined,
                label: s === 'all' ? 'All' : s === 'mine' ? 'Mine' : s === 'company' ? 'Org' : 'Others',
              }))}
            />
          )}
          {nx ? (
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
          ) : (
            <div className="flex items-center gap-1 text-meta">
              <span className="text-fg-4">Sort</span>
              <Tabs
                size="sm"
                label="Sort"
                value={sort}
                onChange={setSort}
                options={(
                  [
                    ['used', 'Runs'],
                    ['trending', 'Trend'],
                    ['work', 'Needs work'],
                    ['tokens', 'Tokens'],
                  ] as const
                ).map(([k, l]) => ({ id: k, label: l }))}
              />
            </div>
          )}
        </div>
        {!nx && (
          <div
            style={cols}
            className={`grid grid-cols-[minmax(0,1fr)_56px_2.5rem_2.25rem] gap-3 border-y border-line py-1.5 label text-fg-4 px-4`}
          >
            <span>Skill</span>
            {!compact && <span>{days}d</span>}
            <span className="text-right">Runs</span>
            <span className="text-right">Score</span>
          </div>
        )}
        <div
          className={`min-h-0 flex-1 overflow-y-auto pb-3 ${nx ? 'border-t border-line' : ''}`}
          // (the list's empty room: a click there is the page in general again)
          onClick={nx ? (e) => e.target === e.currentTarget && (sel || source || change) && clearAll() : undefined}
        >
          {nx && (
            <Button
              variant="ghost"
              onClick={() => setSel(undefined)}
              aria-current={!sel && !change && !source}
              className={`flex w-full !justify-between rounded-none !px-5 py-2 text-left ${!sel && !change && !source && beside ? 'sel-row' : ''}`}
            >
              <span className="text-small font-medium text-fg-1">Overview</span>
              <span className="text-meta text-fg-3">totals and what to do</span>
            </Button>
          )}
          {nx && <ChangeRows current={change?.id} onOpen={(id) => openChange({ id })} />}
          {!v ? (
            q.isError ? (
              <p role="alert" className="p-4 text-small text-fail-text">
                Couldn’t read the runs.
                <Button variant="quiet" onClick={() => void q.refetch()} className="ml-2">
                  Try again
                </Button>
              </p>
            ) : (
              <p className="flex items-center gap-2 p-4 text-small text-fg-3">
                <Spinner size="md" />
                Reading the runs…
              </p>
            )
          ) : (
            rows.map((r, i) =>
              nx ? (
                <Fragment key={r.name}>
                  {placed.get(r.name)!.group !== (i ? placed.get(rows[i - 1].name)!.group : undefined) && (
                    <GroupHead
                      place={hv?.places.find((p) => p.kind === 'source' && p.label === placed.get(r.name)!.group)}
                      selected={source}
                      onSelect={pickSource}
                      name={placed.get(r.name)!.group}
                      n={rows.filter((x) => placed.get(x.name)!.group === placed.get(r.name)!.group).length}
                      fold={tab === 'other' ? !opened.has(placed.get(r.name)!.group) : undefined}
                      onFold={() =>
                        setOpened((o) => {
                          const g = placed.get(r.name)!.group
                          const n = new Set(o)
                          if (n.has(g)) n.delete(g)
                          else n.add(g)
                          return n
                        })
                      }
                    />
                  )}
                  {(tab !== 'other' || opened.has(placed.get(r.name)!.group)) && (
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
                  )}
                </Fragment>
              ) : (
                <Button
                  variant="bare"
                  key={r.name}
                  onClick={() => setSel(r.name)}
                  style={cols}
                  title={`${SOURCE[r.source]}${r.tokens != null ? ` · ${tok(r.tokens)} tokens a load` : ''}${feature.has(r.name) ? ` · Concierge runs it: ${feature.get(r.name)}` : ''}`}
                  className={`grid w-full grid-cols-[minmax(0,1fr)_56px_2.5rem_2.25rem] items-center gap-3 border-l-2 ${nx ? '!px-5' : 'px-4'} py-[7px] text-left transition-colors ${sel === r.name ? 'border-accent bg-accent-soft/50' : 'border-transparent hover:bg-hover/60'}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`truncate font-mono text-small ${r.runs || feature.has(r.name) ? 'text-fg-1' : 'text-fg-3'}`}
                    >
                      {r.name}
                    </span>
                    {feature.has(r.name) && (
                      <Workflow
                        className="size-3 shrink-0 text-fg-4"
                        aria-label={`Concierge runs it: ${feature.get(r.name)}`}
                      />
                    )}
                    {r.mode === 'off' && <span className="shrink-0 text-micro text-fg-4">off</span>}
                  </span>
                  {!compact && <Spark perDay={r.perDay} days={days} />}
                  <span className={`text-right text-small tabular-nums ${r.runs ? 'text-fg-1' : 'text-fg-4'}`}>
                    {r.runs || '–'}
                  </span>
                  <span className="flex items-center justify-end gap-1">
                    {r.runs >= 3 ? (
                      <>
                        <span className={`size-1.5 rounded-full ${VERDICT[r.verdict].dot}`} />
                        <span className="text-small tabular-nums text-fg-2">{r.score}</span>
                      </>
                    ) : (
                      <span className="text-meta text-fg-4">–</span>
                    )}
                  </span>
                </Button>
              ),
            )
          )}
        </div>
      </aside>
      <main
        data-dock-stage={nx ? '' : undefined}
        className={`min-w-0 flex-1 ${nx ? 'overflow-hidden' : 'overflow-y-auto'} ${nx && !beside && pane === 'list' ? 'hidden' : ''}`}
      >
        <div className={nx ? 'h-full' : 'mx-auto max-w-[980px] space-y-4 p-4 sm:p-6'}>
          {nx && !beside && pane === 'list' ? null : !v ? (
            q.isError ? (
              <p className="px-5 pt-3 text-small text-fg-3">
                The numbers did not load. Press Try again on the left; your skills are untouched.
              </p>
            ) : (
              // being read: the overview's shape (its totals, then its parts), so what arrives lands on it
              <div aria-hidden className="space-y-4 px-5 pt-5">
                <SkeletonBox className="h-6 w-40" />
                <SkeletonBox className="h-20 w-full max-w-4xl" delay={80} />
                <SkeletonBox className="h-40 w-full max-w-4xl" delay={160} />
                <SkeletonBox className="h-28 w-full max-w-4xl" delay={240} />
              </div>
            )
          ) : nx && change ? (
            <ChangePage key={change.id} id={change.id} lead={back} onPick={setSel} />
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
              role={role}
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
              v={nx ? counted.v! : v}
              rows={
                nx ? listed.all.filter((r) => counted.health.has(r.name) || placed.get(r.name)?.tab === 'yours') : rows
              }
              hv={nx ? counted.hv : hv}
              health={nx ? counted.health : health}
              feature={feature}
              onPick={setSel}
              toast={toast}
            />
          )}
        </div>
      </main>
    </div>
  )
}

/** The new design: one skill in the list, its runs on the second line and its health at the right (radar and score). */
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
 * The new design: a skill's page and the overview have the same head (PageHead) and one scroll region under it.
 * `skill`: a skill's page, whose measure grows on a wide screen (its own columns, SkillColumns).
 */
function Page({
  head,
  children,
  cols = '@wide:grid-cols-2',
  skill,
}: {
  head: ReactNode
  children: ReactNode
  cols?: string
  skill?: boolean
}) {
  if (designNow() !== 'next') return <>{children}</>
  return (
    <div className="flex h-full min-h-0 flex-col" data-skill-page={skill ? '' : undefined}>
      <div className="sk-head flex-none">{head}</div>
      <div className="stage dock-clear min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {/* one column; two from wide (a stat row or a long card takes both) */}
        <div data-dock-stage="" className={`sk-page grid grid-cols-1 gap-4 px-pane-pad *:min-w-0 ${cols}`}>
          {children}
        </div>
      </div>
    </div>
  )
}

/** Nothing picked: the totals, where each skill stands, what costs the most, what moves, and what to do. */
function Overview({
  lead,
  tools,
  v,
  rows,
  hv,
  health,
  feature,
  onPick,
  toast,
}: {
  lead?: ReactNode
  tools?: ReactNode
  v: View
  rows: Row[]
  hv?: HealthView
  health: Map<string, HealthRow>
  feature: Map<string, string>
  onPick: (n: string) => void
  toast: Toast
}) {
  const loaded = v.skills.reduce((n, s) => n + (s.tokens ?? 0) * s.runs, 0)
  const judged = v.skills.filter((s) => s.runs >= 3)
  const runHealth =
    judged.reduce((t, s) => t + s.score * s.runs, 0) /
    Math.max(
      1,
      judged.reduce((t, s) => t + s.runs, 0),
    )
  const half = (s: Row) => halves(s.perDay, v.days)
  const moving = [...v.skills]
    .filter((s) => s.runs >= 3)
    .sort((a, b) => half(b)[1] - half(b)[0] - (half(a)[1] - half(a)[0]))
  const unused = rows.filter((r) => !r.runs && !feature.has(r.name))
  const [showUnused, setShowUnused] = useState(false)
  // kept on the server: written in the background, there when you come back
  const kept = useApi<Kept<Suggest>>('/skills/advice', { refetchInterval: (q) => (q.state.data?.busy ? 3000 : false) })
  const ai = kept.data?.result,
    asking = !!kept.data?.busy
  useEffect(() => {
    if (kept.data?.error) toast(kept.data.error, 'error')
  }, [kept.data?.error])
  const suggest = useAct(() => api('/skills/suggest', { days: v.days }), { onDone: () => refresh('/skills/advice') })
  const advice = v.advice.filter((a) => a.kind !== 'remove' || a.skill) // the unused have their own row below
  const counts = (['good', 'watch', 'fix'] as const).map(
    (k) => [k, judged.filter((s) => s.verdict === k).length] as const,
  )
  if (designNow() === 'next') {
    // one health number: the mean of the skills' six-score overall (join.ts healthOf), over every skill checked
    const checked = [...health.values()].filter((h) => h.score && !h.removed)
    const score = healthOf(checked)
    const bands = (['ok', 'wait', 'fail'] as const).map(
      (k) => [k, checked.filter((h) => band(h.score!.overall) === k).length] as const,
    )
    const tokens = tokensNowAndAfter(v.skills, health)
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
        cols="sk-over h-full"
      >
        <div className="card col-span-full grid grid-cols-3 divide-x divide-line">
          <Kpi label="Runs" value={v.runs} sub={`${v.days} days · ${v.skills.length} of ${rows.length} skills ran`} />
          <Kpi label="Health" value={score ?? '–'} sub={hv ? `${checked.length} skills checked` : '\u00a0'}>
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
        </div>
        {/* the three lists take the room the window leaves (data-fit): each shows the rows that fit, "N more" the rest */}
        <div
          data-fit
          className="sk-lists col-span-full grid min-h-0 grid-cols-1 gap-4 *:min-w-0 @mid:grid-cols-2 @ultra:grid-cols-4"
        >
          <WaitsOnYou
            hv={hv}
            health={health}
            advice={v.advice}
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
          <TokenShare rows={v.skills} onPick={onPick} top={5} />
          <BiggestSavings hv={hv} health={health} onPick={onPick} />
        </div>
        <div className="col-span-full">
          <DayChart perDay={v.perDay} days={v.days} label="Runs with a skill, per day" height={96} />
        </div>
      </Page>
    )
  }
  return (
    <Page
      head={
        <PageHead lead={lead} tools={tools} name="Overview" sub="Totals, where each skill stands, and what to do" />
      }
    >
      <div className="card col-span-full grid grid-cols-2 divide-line lg:grid-cols-4 lg:divide-x">
        <Kpi
          label="Runs"
          value={v.runs}
          sub={`${v.days} days · ${v.runs ? pct(v.withSkill / v.runs) : '–'} loaded a skill`}
        />
        <Kpi label="Health" value={judged.length ? Math.round(runHealth) : '–'} sub="score, weighted by runs">
          <span className="flex h-1.5 overflow-hidden rounded-full bg-fill">
            {counts.map(
              ([k, n]) =>
                n > 0 && (
                  <span
                    key={k}
                    className={`${VERDICT[k].dot} border-r-2 border-surface-1 last:border-r-0`}
                    style={{ width: `${(n / judged.length) * 100}%` }}
                    title={`${VERDICT[k].label}: ${n}`}
                  />
                ),
            )}
          </span>
        </Kpi>
        <Kpi
          label="In use"
          value={
            <>
              {v.skills.length}
              <span className="text-title font-normal text-fg-4"> / {v.installed.length}</span>
            </>
          }
          sub={`${unused.length} unused · ${feature.size} run by Concierge`}
        />
        <Kpi label="Tokens loading skills" value={tok(loaded)} sub="their files, on every run" />
      </div>
      <DayChart perDay={v.perDay} days={v.days} label="Runs with a skill, per day" />
      <TokenShare rows={v.skills} onPick={onPick} />
      {judged.length >= 2 && (
        <Fold
          id="matrix"
          name="Usage and health"
          note="each skill with 3 runs or more: how often it runs, against how well"
        >
          <Matrix rows={v.skills} onPick={onPick} />
        </Fold>
      )}
      {moving.length > 0 && (
        <Fold id="moving" name="Moving" note="first half of the period → second">
          <section className="card p-4">
            <ul className="space-y-1.5">
              {[...moving]
                .sort((a, b) => Math.abs(half(b)[1] - half(b)[0]) - Math.abs(half(a)[1] - half(a)[0]))
                .slice(0, 7)
                .map((s) => (
                  <li key={s.name}>
                    <Button
                      variant="bare"
                      onClick={() => onPick(s.name)}
                      className="group grid w-full grid-cols-[minmax(0,1fr)_56px_4.5rem_3.5rem] items-center gap-3 text-left text-small"
                    >
                      <span className="truncate font-mono text-fg-2 group-hover:text-fg-1">{s.name}</span>
                      <Spark perDay={s.perDay} days={v.days} />
                      <span className="text-right tabular-nums text-fg-3">
                        {half(s)[0]} → {half(s)[1]}
                      </span>
                      <span className="text-right">
                        <Trend now={half(s)[1]} before={half(s)[0]} />
                      </span>
                    </Button>
                  </li>
                ))}
            </ul>
          </section>
        </Fold>
      )}
      <section className="col-span-full space-y-2 @wide:col-span-1">
        <h3 className="text-body font-semibold text-fg-1">What to do</h3>
        {advice.map((a, i) => (
          <div key={i} className="card flex items-start gap-3 p-4">
            <span className={`mt-px shrink-0 rounded-full px-2 py-px text-meta font-medium ${ADVICE[a.kind].cls}`}>
              {ADVICE[a.kind].label}
            </span>
            <div className="min-w-0 flex-1">
              {a.skill ? (
                <Button
                  variant="bare"
                  onClick={() => onPick(a.skill!)}
                  className="text-body font-medium text-fg-1 hover:underline"
                >
                  {a.title}
                </Button>
              ) : (
                <span className="text-body font-medium text-fg-1">{a.title}</span>
              )}
              <p className="mt-0.5 text-small text-fg-2">{a.why}</p>
            </div>
          </div>
        ))}
        {unused.length > 0 && (
          <div className="card p-4">
            <Button
              variant="bare"
              onClick={() => setShowUnused((x) => !x)}
              className="flex w-full items-center gap-3 text-left"
            >
              <span className={`shrink-0 rounded-full px-2 py-px text-meta font-medium ${ADVICE.remove.cls}`}>
                Unused
              </span>
              <span className="min-w-0 flex-1 text-body font-medium text-fg-1">
                {unused.length} skill{unused.length === 1 ? '' : 's'} no run loaded in {v.days} days
              </span>
              <span className="text-meta text-fg-3">{showUnused ? 'Hide' : 'Show'}</span>
            </Button>
            {showUnused && (
              <div className="mt-3 flex flex-wrap gap-1">
                {unused.map((r) => (
                  <Button
                    variant="bare"
                    key={r.name}
                    onClick={() => onPick(r.name)}
                    className="rounded-chip bg-hover px-1.5 py-0.5 font-mono text-meta text-fg-2 hover:text-fg-1"
                  >
                    {r.name}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
      <section className="col-span-full self-start @wide:col-span-1">
        <div className="card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-60 flex-1">
              <p className="text-body font-medium text-fg-1">Proposals from what you told the agents</p>
              <p className="text-small text-fg-3">
                A small model reads your messages to the agents and the scores, and drafts new skills or changes. A few
                cents.
              </p>
            </div>
            <Btn variant={ai ? 'quiet' : 'primary'} act={suggest} busy={asking || suggest.pending} icon={Sparkles}>
              {asking ? 'Drafting… you can leave' : ai ? 'Draft again' : 'Draft proposals'}
            </Btn>
          </div>
          {ai && (
            <div className="mt-3 space-y-3 border-t border-line pt-3">
              <p className="text-meta text-fg-4">
                Written {ago(ai.at)} over {ai.days} days · from {ai.from} of your messages · ${ai.costUsd.toFixed(3)}
              </p>
              {ai.suggestions.map((s, i) => (
                <div key={i}>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-px text-meta font-medium ${ADVICE[s.kind].cls}`}>
                      {ADVICE[s.kind].label}
                    </span>
                    <span className="text-body font-medium text-fg-1">{s.title}</span>
                  </div>
                  <p className="mt-0.5 text-small text-fg-2">{s.why}</p>
                  <p className="mt-1 whitespace-pre-wrap rounded-ctl bg-hover px-3 py-2 text-small text-fg-1">
                    {s.change}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </Page>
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
  role,
  feature,
  h,
  onChange,
}: {
  r: Row
  /** opens the change across skills it is part of */
  onChange?: (c: { id: string }) => void
  /** its health row (the new design), when a check read it */
  h?: HealthRow
  days: number
  toast: Toast
  onRemoved: () => void
  owner: Owner
  role: Role
  feature?: string
  lead?: ReactNode
  tools?: ReactNode
}) {
  // another role's skill: used as it is, changed only from that role
  const mine = owner === 'shared' || owner === role
  const own = (o: Owner, undo = true): Promise<void> =>
    api('/roles/skill', { name: r.name, owner: o }).then(
      () => {
        refresh('/roles')
        toast(
          o === 'shared' ? 'Shared with every role' : `Now only ${ROLES[o].label}'s`,
          'ok',
          designNow() === 'next' && undo ? { undo: () => void own(owner, false) } : undefined,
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
  const { armed, arm } = useArm() // removing takes a second click, the same way everywhere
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
  const canRemove = mine && r.source !== 'plugin' && r.mode !== 'off'
  const nx = designNow() === 'next'
  const [early, late] = halves(r.perDay, days)
  const judged = r.runs >= 3
  const removeBtn = canRemove ? (
    <Button
      variant="outline"
      icon={Trash2}
      armed={armed === 'remove'}
      onClick={() => arm('remove', remove)}
      className="hover:text-fail-text"
    >
      {armed === 'remove' ? (
        <ArmLabel>{r.source === 'company' ? 'Confirm: turn off' : 'Confirm: remove'}</ArmLabel>
      ) : r.source === 'company' ? (
        'Turn off here'
      ) : (
        'Remove'
      )}
    </Button>
  ) : undefined
  const removeNx = canRemove ? (
    <Confirm variant="ghost" icon={Trash2} confirm="Confirm" onConfirm={remove} className="data-armed:text-fail-text">
      {r.source === 'company' ? 'Turn off here' : 'Remove'}
    </Confirm>
  ) : undefined
  const improveCard = (
    <div className="card col-span-full p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-60 flex-1">
          <p className="text-body font-medium text-fg-1">What to change</p>
          <p className="text-small text-fg-3">
            A model reads the skill, how its runs went and what you told the agents in them: edits for the goal, and how
            to spend fewer tokens.
          </p>
        </div>
        <Btn
          variant={imp ? 'quiet' : 'primary'}
          act={improve}
          busy={asking || improve.pending}
          disabled={!mine}
          tip={mine ? undefined : `Switch to ${OWNER_LABEL(owner)} to change it`}
          icon={Wand}
        >
          {asking ? 'Reading… you can leave' : imp ? 'Again' : 'Suggest improvements'}
        </Btn>
      </div>
      {imp && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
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
                  variant={nx ? 'ghost' : 'bare'}
                  size="sm"
                  onClick={() => navigator.clipboard.writeText(c.edit).then(() => toast('Copied'))}
                  className={nx ? 'shrink-0' : 'shrink-0 text-meta text-fg-3 hover:text-fg-1'}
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
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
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
              </div>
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
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 text-small">
                  <b className="font-semibold text-fg-1">
                    New skill <span className={nx ? '' : 'font-mono'}>{n.name}</span>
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
              </div>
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
        </div>
      )}
    </div>
  )
  // the new design: one page for the skill. Health (radar and reasons) beside its use, then the change waiting, the
  // findings and the versions; a skill no check reads (an organization's) keeps the model's suggestions instead
  const hd = useSkillHealth(h?.key)
  // where it really comes from: the source the health check read it in (its repository, as renamed), else its kind
  const hvq = useApi<HealthView>(h ? '/skills/health' : undefined)
  const where = hvq.data?.places.find((p) => p.key === h?.place)?.label
  const usage = (
    <section className="card">
      <SectionLabel>Usage</SectionLabel>
      <div className="grid grid-cols-3 divide-x divide-line">
        <Kpi
          label="Runs"
          value={r.runs}
          sub={
            <span className="inline-flex items-center gap-1.5">
              {early} → {late} <Trend now={late} before={early} />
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
              ? `${tok(h!.proposal!.tokensAfter)} with the change`
              : r.tokens && r.runs
                ? `${tok(r.tokens * r.runs)} over its runs`
                : ' '
          }
        />
      </div>
      {r.runs > 0 && (
        <ul className="space-y-1 pt-2">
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
        </ul>
      )}
      {r.runs > 0 && <DayChart bare perDay={r.perDay} days={days} label="Runs per day" height={64} />}
    </section>
  )
  const nextBody = (
    <>
      {!mine && (
        <p className="col-span-full text-small text-fg-3">
          {OWNER_LABEL(owner)}'s skill: change it as {OWNER_LABEL(owner)}.
        </p>
      )}
      <SkillColumns
        d={hd.data}
        health={!!h}
        removed={h?.removed}
        versions={h?.versions}
        usage={usage}
        improve={!h && improveCard}
      />
    </>
  )
  return (
    <Page
      skill
      cols=""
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
            <>
              {hd.data?.change && onChange && (
                <Chip
                  dot={hd.data.change.stale ? 'wait' : 'accent'}
                  onClick={() => onChange({ id: hd.data!.change!.id })}
                  tip={hd.data.change.note}
                >
                  Part of change: {hd.data.change.title}
                </Chip>
              )}
              {h?.local && <MoveInto name={r.name} skillKey={h.key} toast={toast} />}
              {mine && (
                <Select<Owner>
                  size="sm"
                  label="Belongs to"
                  value={owner}
                  onChange={(o) => o !== owner && own(o)}
                  options={([role, 'shared'] as Owner[]).map((o) => ({
                    value: o,
                    label: o === 'shared' ? 'Every role' : `${ROLES[role].label} only`,
                    short: `Belongs to: ${o === 'shared' ? 'every role' : `${ROLES[role].label} only`}`,
                  }))}
                />
              )}
              {tools}
            </>
          }
          primary={removeNx}
        />
      }
    >
      {designNow() === 'next' ? (
        nextBody
      ) : (
        <>
          {designNow() !== 'next' && (
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-mono text-title font-semibold text-fg-1">{r.name}</h2>
                <p className="mt-0.5 text-small text-fg-3">
                  {SOURCE[r.source]}
                  {r.mode === 'off' ? ' · turned off here' : ''}
                  {feature ? ` · Concierge runs it for ${feature}` : ''}
                  {r.lastAt
                    ? ` · last used ${new Date(r.lastAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                    : ' · no run loaded it in this period'}
                </p>
              </div>
              {removeBtn}
            </div>
          )}
          {mine && designNow() !== 'next' ? (
            <div className="col-span-full flex flex-wrap items-center gap-2 text-small text-fg-3">
              <span>Belongs to</span>
              <Tabs<Owner>
                size="sm"
                label="Belongs to"
                value={owner}
                onChange={(o) => o !== owner && own(o)}
                options={([role, 'shared'] as Owner[]).map((o) => ({
                  id: o,
                  label: o === 'shared' ? 'Every role' : `${ROLES[role].label} only`,
                }))}
              />
            </div>
          ) : mine ? null : (
            <p className="col-span-full rounded-ctl bg-hover/60 px-3 py-2 text-small text-fg-2">
              {OWNER_LABEL(owner)}'s skill: you can use it as {ROLES[role].label}, but change it only as{' '}
              {OWNER_LABEL(owner)}, or share it with every role from there.
            </p>
          )}
          <div className="card col-span-full grid grid-cols-2 divide-line lg:grid-cols-4 lg:divide-x">
            <Kpi
              label="Score"
              value={
                judged ? (
                  <span className="inline-flex items-center gap-2">
                    {r.score}
                    <span
                      className={`rounded-full px-2 py-px text-meta font-medium ${VERDICT[r.verdict].soft} ${VERDICT[r.verdict].text}`}
                    >
                      {VERDICT[r.verdict].label}
                    </span>
                  </span>
                ) : (
                  '–'
                )
              }
              sub={judged ? 'out of 100' : 'needs 3 runs to judge'}
            />
            <Kpi
              label="Runs"
              value={r.runs}
              sub={
                <span className="inline-flex items-center gap-1.5">
                  {early} → {late} by half <Trend now={late} before={early} />
                </span>
              }
            />
            <Kpi
              label="Cost"
              value={`$${r.costUsd.toFixed(2)}`}
              sub={r.runs ? `$${(r.costUsd / r.runs).toFixed(2)} a run · ${r.turns.toFixed(0)} turns` : 'no runs'}
            />
            <Kpi
              label="Tokens a load"
              value={tok(r.tokens)}
              sub={r.tokens && r.runs ? `${tok(r.tokens * r.runs)} over its runs` : 'its file, loaded each run'}
            />
          </div>
          {r.runs > 0 && (
            <section className="card p-4">
              <div className="mb-3 flex items-baseline gap-2">
                <span className="text-small font-medium text-fg-1">What makes the score</span>
                <span className="text-meta text-fg-3">each part weighted as shown</span>
              </div>
              <ul className="space-y-2.5">
                {parts(r).map((p) => (
                  <li key={p.label} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-small">
                    <span className="text-fg-2">
                      {p.label} <span className="text-meta text-fg-4">{p.weight}%</span>
                    </span>
                    <span className="relative h-2 rounded-full bg-fill">
                      <span
                        className={`absolute inset-y-0 left-0 rounded-full ${p.v >= 0.85 ? 'bg-ok' : p.v >= 0.7 ? 'bg-wait' : 'bg-fail'}`}
                        style={{ width: `${Math.max(2, p.v * 100)}%` }}
                      />
                    </span>
                    <Tip text={p.note} className="justify-self-end">
                      <span className="text-right tabular-nums text-fg-1">{pct(p.v)}</span>
                    </Tip>
                  </li>
                ))}
              </ul>
              {r.reasons.length > 0 && (
                <p className="mt-3 border-t border-line pt-2.5 text-small text-fg-2">{r.reasons.join('; ')}.</p>
              )}
            </section>
          )}
          {r.runs > 0 && <DayChart perDay={r.perDay} days={days} label="Runs per day" />}
          {improveCard}
        </>
      )}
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
  if (url && place)
    return (
      <div className={`flex h-ctl-sm items-center justify-between gap-2 px-5 pt-2 ${on ? 'sel-row' : ''}`}>
        <Tip
          text={
            on
              ? 'The chat box talks to this source. Click again to name it (Personal, Work)'
              : 'Talk to this source in the chat box: a change across its skills, a sync'
          }
        >
          <Button
            variant="ghost"
            size="sm"
            aria-current={on || undefined}
            onClick={() => (on ? setNaming(true) : onSelect({ key: place.key, name }))}
            className="!px-0 label text-fg-3"
          >
            {name}
          </Button>
        </Tip>
        <span className="nums text-meta text-fg-4">{n}</span>
      </div>
    )
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 truncate label text-fg-3">
        {fold !== undefined && (
          <ChevronRight className={`size-3 shrink-0 transition-transform ${fold ? '' : 'rotate-90'}`} aria-hidden />
        )}
        {name}
      </span>
      <span className="nums text-meta text-fg-4">{n}</span>
    </>
  )
  return fold === undefined ? (
    <div className="flex h-ctl-sm items-center justify-between gap-2 px-5 pt-2">{body}</div>
  ) : (
    <Button
      variant="ghost"
      onClick={onFold}
      aria-expanded={!fold}
      className="flex h-ctl-sm w-full !justify-between gap-2 rounded-none !px-5 text-left"
    >
      {body}
    </Button>
  )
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
