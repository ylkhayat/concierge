import { Check, ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Plan } from '../../server/plans.ts'
import { ActBtn, Button } from '../design/Button.tsx'
import { anchorTo, hide, showAt } from '../design/pop.ts'
import { Tip } from '../design/Tip.tsx'
import { api, designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { remember } from '../query.ts'
import { PickPill } from '../ui/Pick.tsx'
import { Tabs } from '../components/Tabs.tsx'
import { Pop } from '../next/kit/Pop.tsx'
import { Part, Stat } from './panel.tsx'
import { DAY, fmt, forecast, type Level, type SetPlan } from './shared.tsx'
import { mustOnly, workLeft } from './must.ts'
import { shortVerdict, span, type Short } from './verdict.ts'

// --- where the plan stands: brief, shape, slice, fit, Linear -----------------------------------------------------------
export type Stage = { id: string; label: string; done: boolean; ask?: string; hint: string }
export function stagesOf(p: Plan, fits: boolean | undefined, github = false): Stage[] {
  const heads = p.nodes.filter((n) => n.kind === 'epic' || n.kind === 'milestone'),
    tickets = p.nodes.filter((n) => n.kind === 'ticket')
  const sliced = !!tickets.length && heads.every((h) => tickets.some((t) => t.parent === h.id))
  const estimated = tickets.length > 0 && tickets.filter((t) => t.estimate).length / tickets.length >= 0.8
  const items = p.nodes.filter((n) => n.kind !== 'goal')
  return [
    {
      id: 'brief',
      label: 'Brief',
      done: !!(p.brief.trim() || p.project?.vision),
      hint: 'What the project is for, who it serves, by when',
    },
    {
      id: 'shape',
      label: 'Shape',
      done: heads.length > 0,
      ask:
        p.method === 'waterfall'
          ? 'Shape this into phases, in order'
          : 'Shape this into epics: outcomes a user would notice',
      hint: p.method === 'waterfall' ? 'Phases in order' : 'Epics: outcomes a user would notice',
    },
    {
      id: 'slice',
      label: 'Slice',
      done: sliced,
      ask: 'Slice every epic into thin tickets, each a few days at most, with acceptance criteria',
      hint: 'Thin tickets under each epic',
    },
    {
      id: 'fit',
      label: 'Fit',
      done: fits === undefined ? estimated : fits && estimated,
      ask: p.appetite
        ? `Estimate every ticket and fit the plan to the ${p.appetite.weeks}-week appetite: move what doesn't fit under Later`
        : 'Estimate every ticket in points',
      hint: p.appetite ? `Within the ${p.appetite.weeks}-week appetite` : 'Estimated, and within the time it is worth',
    },
    {
      id: 'linear',
      label: github ? 'GitHub' : 'Linear',
      done: items.length > 0 && items.every((n) => n.created),
      hint: github ? 'Created as GitHub issues' : 'Created in Linear',
    },
  ]
}
export { Row as PlanRow } from './panel.tsx'
/**
 * The new design's one "Plan" chip: where the plan stands (the five steps, as one rail), the forecast in three numbers,
 * what the forecast rests on and how the map is drawn (one line each, the control at the line's end), how ready the
 * plan is, and the work cut from it.
 */
export function PlanChip({
  stages,
  onStep,
  numbers,
  settings,
  ready,
  cut,
  onRestore,
  onSelect,
}: {
  stages: Stage[]
  onStep: (s: Stage) => void
  numbers?: { pct: number; done: number; total: number; points: number; guessed: number; lands: string; due?: string }
  settings?: ReactNode
  ready?: ReactNode
  cut?: { id: string; title: string }[]
  onRestore?: (id: string) => void
  onSelect?: (id: string) => void
}) {
  const current = stages.findIndex((s) => !s.done)
  return (
    <Pop
      wide
      label={
        <span>
          Plan
          <span className="plan-chip-word text-fg-3">{current < 0 ? ' · done' : ` · ${stages[current].label}`}</span>
        </span>
      }
      place={{ side: 'bottom', align: 'end' }}
    >
      <Part first name={current < 0 ? `All ${stages.length} steps done` : `Step ${current + 1} of ${stages.length}`}>
        <ol aria-label="Where the plan stands" className="grid grid-cols-5 gap-1">
          {stages.map((s, i) => (
            <li key={s.id} className="min-w-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  const pop = e.currentTarget.closest<HTMLElement>('[popover]')
                  if (pop) hide(pop)
                  onStep(s)
                }}
                aria-current={i === current ? 'step' : undefined}
                aria-label={`${s.label}${s.done ? ', done' : ''}`}
                className="flex h-auto w-full flex-col !items-stretch gap-1.5 !px-0 !py-1 hover:bg-transparent"
              >
                <span
                  aria-hidden
                  className={`h-1 rounded-full ${s.done ? 'bg-ok' : i === current ? 'bg-accent' : 'bg-fill-strong'}`}
                />
                <span
                  className={`flex items-center gap-1 truncate text-meta ${i === current ? 'font-semibold text-fg-1' : s.done ? 'text-fg-2' : 'text-fg-4'}`}
                >
                  {s.done && <Check aria-hidden className="size-3 shrink-0 text-ok-text" />}
                  {s.label}
                </span>
              </Button>
            </li>
          ))}
        </ol>
        {current >= 0 && <p className="mt-1.5 text-meta text-fg-3">Next: {stages[current].hint}</p>}
      </Part>
      {numbers && (
        <Part name="Forecast">
          <div className="flex items-start justify-between gap-3">
            <Stat value={`${numbers.pct}%`} what={`done · ${numbers.done}/${numbers.total}`} />
            <Stat
              at="center"
              value={`${numbers.points} pt`}
              what={numbers.guessed ? `left · ${numbers.guessed} guessed` : 'left'}
            />
            <Stat at="end" value={`~${numbers.lands}`} what={numbers.due ? `lands · due ${numbers.due}` : 'lands'} />
          </div>
          <div aria-hidden className="mt-2.5 h-1 overflow-hidden rounded-full bg-fill-strong">
            <span className="block h-full rounded-full bg-ok" style={{ width: `${numbers.pct}%` }} />
          </div>
        </Part>
      )}
      {settings && (
        <Part name="Tune">
          <div className="flex flex-col gap-1">{settings}</div>
        </Part>
      )}
      {ready && <Part name="Readiness">{ready}</Part>}
      {cut && cut.length > 0 && (
        <Part name={`Cut from this plan · ${cut.length}`}>
          <ul className="-mx-1.5">
            {cut.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelect?.(n.id)}
                  className="min-w-0 flex-1 !justify-start truncate text-left text-fg-1"
                >
                  {n.title}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onRestore?.(n.id)}
                  className="shrink-0 !text-accent-text"
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </Pop>
  )
}

export function StageBar({ stages, onStep }: { stages: Stage[]; onStep: (s: Stage) => void }) {
  const current = stages.findIndex((s) => !s.done)
  return (
    // a phone: the steps by number, only the current one named (their names are the buttons' titles and labels)
    <ol
      aria-label="Where the plan stands"
      className={`flex min-w-0 max-w-full items-center gap-1 ${designNow() === 'next' ? '' : 'flex-wrap'}`}
    >
      {stages.map((s, i) => (
        <li key={s.id} className="flex items-center gap-1">
          {i > 0 && (
            <span
              aria-hidden
              className={`h-px ${designNow() === 'next' ? 'w-2' : 'w-4 max-sm:w-2'} ${stages[i - 1].done ? 'bg-accent/60' : 'bg-line'}`}
            />
          )}
          <Button
            variant="bare"
            onClick={() => onStep(s)}
            tip={`${s.label}: ${s.hint}`}
            aria-label={`${s.label}${s.done ? ', done' : ''}`}
            aria-current={i === current ? 'step' : undefined}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-meta font-medium transition-colors ${i === current ? 'bg-fill-strong text-fg-1 ring-1 ring-line-strong' : s.done ? 'text-fg-2 hover:bg-hover hover:text-fg-1' : 'text-fg-3 hover:bg-hover hover:text-fg-1'}`}
          >
            <span
              className={`flex size-4 items-center justify-center rounded-full text-micro ${i === current ? 'bg-surface-1' : s.done ? 'bg-ok/15 text-ok-text' : 'ring-1 ring-fg-4/40'}`}
            >
              {s.done ? <Check aria-hidden className="size-3" /> : i + 1}
            </span>
            <span className={i === current ? '' : designNow() === 'next' ? 'hidden' : 'max-xl:hidden'}>{s.label}</span>
          </Button>
        </li>
      ))}
    </ol>
  )
}

/** The tuning controls below xl: a pill that opens them over the map (the platform's popover, as the kit's Menu), so the bar keeps its height. */
function TunePanel({ children }: { children: ReactNode }) {
  const id = 'tune' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const btn = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (pop.current && btn.current) anchorTo(pop.current, btn.current, { side: 'bottom', align: 'end' })
  })
  useEffect(() => {
    const p = pop.current
    if (!p) return
    const f = (e: Event) => setOpen((e as ToggleEvent).newState === 'open')
    p.addEventListener('beforetoggle', f)
    return () => p.removeEventListener('beforetoggle', f)
  }, [])
  return (
    <>
      <Button
        ref={btn}
        variant="outline"
        size="sm"
        popoverTarget={id}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.preventDefault()
          if (pop.current?.matches(':popover-open')) hide(pop.current)
          else if (pop.current && btn.current) showAt(pop.current, btn.current, { side: 'bottom', align: 'end' })
        }}
        className={open ? 'bg-fill-strong' : ''}
      >
        Tune
      </Button>
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="Tune the forecast"
        className="pop hidden w-max max-w-[92vw] flex-col items-start open:flex gap-3 overflow-visible rounded-ctl bg-surface-2 p-3 text-small shadow-e2"
      >
        {children}
      </div>
    </>
  )
}

/** Where the plan stands in one phrase and its tone (the page's head says it short, `short`; the Tune panel says the rest). */
export function verdictOf(p: Plan): { verdict: string; tone: 'ok' | 'bad' | 'none'; short: Short } {
  const pr = p.project
  const people = p.people ?? Math.max(1, pr?.members ?? 1),
    pace = p.pace ?? 5
  const f = forecast(p.nodes, people, pace, Date.now(), p.links)
  // the must-haves alone: what the dates and the appetite are held to, when some of the plan is only nice to have
  const fm = forecast(mustOnly(p.nodes), people, pace, Date.now(), p.links),
    nice = fm.total < f.total,
    due = nice ? fm.at : f.at
  const target = Date.parse(pr?.targetDate ?? '') || undefined
  const appetiteEnd = p.appetite ? Date.parse(p.appetite.from) + p.appetite.weeks * 7 * DAY : undefined
  const late = target ? Math.ceil((due - target) / DAY) : undefined
  const over = appetiteEnd ? Math.ceil((due - appetiteEnd) / DAY) : undefined
  const short = shortVerdict({
    over,
    late,
    appetiteWeeks: p.appetite?.weeks,
    nice,
    weeks: f.weeks,
    mustWeeks: fm.weeks,
  })
  if (over !== undefined)
    return {
      verdict:
        over > 0
          ? `${nice ? 'Must-haves ' : ''}${span(over)} over the ${p.appetite!.weeks}-week appetite`
          : `${nice ? 'Must-haves fit' : 'Fits'} the ${p.appetite!.weeks}-week appetite`,
      tone: over > 0 ? 'bad' : 'ok',
      short,
    }
  if (late !== undefined)
    return {
      verdict: `${nice ? 'Must-haves ' : ''}${late > 0 ? `${span(late)} late` : nice ? 'on track' : 'On track'}`,
      tone: late > 0 ? 'bad' : 'ok',
      short,
    }
  return {
    verdict: workLeft(f.weeks, nice ? fm.weeks : undefined),
    tone: 'none',
    short,
  }
}

/** The plan's one bar: where it stands and the verdict, how much of it to show, and the three numbers the forecast
 *  rests on (people, pace, appetite), all in reach. */
export function PlanBar({
  p,
  set,
  say,
  level,
  onLevel,
  legend,
  onLegend,
  prdOn,
  onPrd,
  status,
  tools,
  lead,
  after,
  chip,
  noSwitch,
}: {
  /** the views' switch is elsewhere (the lane's tab row, where the board is a tab of it) */
  noSwitch?: boolean
  lead?: ReactNode
  /** the new design: the "Plan" chip's own parts (the steps, the work cut) */ chip?: {
    stages: Stage[]
    onStep: (s: Stage) => void
    cut: { id: string; title: string }[]
    onRestore: (id: string) => void
    onSelect: (id: string) => void
  }
  /** the new design: at the end of the row */ after?: ReactNode
  p: Plan
  set: SetPlan
  say: (t: string) => unknown
  level?: Level
  onLevel: (l: Level) => void
  legend: boolean
  onLegend: () => void
  prdOn: boolean
  onPrd: () => void
  status?: ReactNode
  tools?: ReactNode
}) {
  const nx = designNow() === 'next'
  const basic = useBasic()
  const pr = p.project
  const people = p.people ?? Math.max(1, pr?.members ?? 1),
    pace = p.pace ?? 5
  const f = forecast(p.nodes, people, pace, Date.now(), p.links)
  // the must-haves alone: what the dates and the appetite are held to, when some of the plan is only nice to have
  const fm = forecast(mustOnly(p.nodes), people, pace, Date.now(), p.links),
    nice = fm.total < f.total,
    due = nice ? fm.at : f.at
  const target = Date.parse(pr?.targetDate ?? '') || undefined
  const appetiteEnd = p.appetite ? Date.parse(p.appetite.from) + p.appetite.weeks * 7 * DAY : undefined
  // how far over, in days (exact: a day over is over), said in weeks once it is more than one
  const late = target ? Math.ceil((due - target) / DAY) : undefined
  const over = appetiteEnd ? Math.ceil((due - appetiteEnd) / DAY) : undefined
  const bad = (over ?? late ?? 0) > 0,
    known = over !== undefined || late !== undefined
  const verdict =
    over !== undefined
      ? over > 0
        ? `${nice ? 'Must-haves ' : ''}${span(over)} over the ${p.appetite!.weeks}-week appetite`
        : `${nice ? 'Must-haves fit' : 'Fits'} the ${p.appetite!.weeks}-week appetite`
      : late !== undefined
        ? late > 0
          ? `${nice ? 'Must-haves ' : ''}${span(late)} late`
          : nice
            ? 'Must-haves on track'
            : 'On track'
        : workLeft(f.weeks, nice ? fm.weeks : undefined)
  const pct = f.total ? Math.round((100 * f.done) / f.total) : 0
  // (the new design: one line each, the name at its start and the control at its end, all the controls one width)
  const line = nx
    ? 'flex min-h-8 w-full items-center justify-between gap-3 text-fg-2'
    : 'inline-flex items-center gap-1.5 text-fg-3'
  const stepper = (v: number, on: (n: number) => void, label: string, unit: string) => (
    <span className={line}>
      {label}
      <span className="inline-flex items-center rounded-ctl bg-fill">
        <Button
          variant="bare"
          onClick={() => on(Math.max(1, v - 1))}
          aria-label={`Fewer ${unit}`}
          className="rounded-l-ctl px-2 py-1 text-fg-3 hover:bg-fill-strong hover:text-fg-1"
        >
          −
        </Button>
        <b className={`${nx ? 'min-w-12' : 'min-w-5'} text-center font-semibold tabular-nums text-fg-1`}>{v}</b>
        <Button
          variant="bare"
          onClick={() => on(v + 1)}
          aria-label={`More ${unit}`}
          className="rounded-r-ctl px-2 py-1 text-fg-3 hover:bg-fill-strong hover:text-fg-1"
        >
          +
        </Button>
      </span>
    </span>
  )
  const controls = (
    <>
      {stepper(people, (n) => void set({ people: n }), 'People', 'people')}
      {stepper(pace, (n) => void set({ pace: n }), 'Pace (pt/wk)', 'points a week')}
      {/* appetite: a stepper like People and Pace, a week a step; below one week it has none */}
      <Tip text="How much time the work is worth: the plan fits its scope into it" className={nx ? 'w-full' : ''}>
        <span className={line}>
          Appetite
          <span className="inline-flex items-center rounded-ctl bg-fill">
            <Button
              variant="bare"
              onClick={() => void set({ appetite: Math.max(0, (p.appetite?.weeks ?? 0) - 1) || null })}
              disabled={!p.appetite}
              aria-label="Less time"
              className="rounded-l-ctl px-2 py-1 text-fg-3 hover:bg-fill-strong hover:text-fg-1 disabled:opacity-40"
            >
              −
            </Button>
            <b className="min-w-12 text-center font-semibold tabular-nums text-fg-1">
              {p.appetite ? `${p.appetite.weeks} wk` : 'None'}
            </b>
            <Button
              variant="bare"
              onClick={() => void set({ appetite: (p.appetite?.weeks ?? 0) + 1 })}
              aria-label="More time"
              className="rounded-r-ctl px-2 py-1 text-fg-3 hover:bg-fill-strong hover:text-fg-1"
            >
              +
            </Button>
          </span>
        </span>
      </Tip>
      {!nx && (
        <Tip text="What the marks on the map mean">
          <PickPill on={legend} onClick={onLegend}>
            Key
          </PickPill>
        </Tip>
      )}
      {!nx && (
        <Tip text="The agreement: what product and engineering agreed (it wins), and the engineering decisions since">
          <PickPill on={prdOn} onClick={onPrd}>
            PRD
          </PickPill>
        </Tip>
      )}
    </>
  )
  // the new design: the stage bar, the three views and Tune, in one row of a fixed height; the verdict is in the head
  if (nx)
    return (
      <>
        {!noSwitch && (
          <Tabs
            size="md"
            as="tab"
            label="How much to show"
            value={prdOn && !basic ? 'prd' : basic && level !== 'board' ? 'tickets' : (level ?? 'streams')}
            onChange={(v) => (v === 'prd' ? !prdOn && onPrd() : onLevel(v))}
            options={[
              { id: 'board', label: 'Board', title: 'The goal, its streams and the plans around it' },
              ...(basic
                ? []
                : [
                    { id: 'overview' as const, label: 'Overview', title: 'Every stream as one line of progress' },
                    { id: 'streams' as const, label: 'Streams', title: 'Each stream with its tickets along it' },
                  ]),
              { id: 'tickets', label: 'Tickets', title: 'Every ticket by name' },
              ...(basic
                ? []
                : [{ id: 'prd' as const, label: 'Agreement', title: 'What product and engineering agreed' }]),
            ]}
          />
        )}
        {chip ? (
          <PlanChip
            stages={chip.stages}
            onStep={chip.onStep}
            cut={chip.cut}
            onRestore={chip.onRestore}
            onSelect={chip.onSelect}
            numbers={{
              pct,
              done: f.done,
              total: f.total,
              points: f.points,
              guessed: f.guessed ?? 0,
              lands: fmt(f.at),
              due: target ? fmt(target) : undefined,
            }}
            settings={
              basic ? undefined : (
                <>
                  {controls}
                  {tools}
                </>
              )
            }
            ready={basic ? undefined : status}
          />
        ) : (
          <>
            {lead}
            <TunePanel>
              <span className="text-fg-2">
                <b className="font-semibold text-fg-1">{pct}%</b> done · {f.done}/{f.total} ·{' '}
                <b className="font-semibold text-fg-1">{f.points}</b> pt left
                {f.guessed ? ` (${f.guessed} guessed)` : ''} · lands{' '}
                <b className="font-semibold text-fg-1">~{fmt(f.at)}</b>
                {target ? ` · due ${fmt(target)}` : ''}
              </span>
              {!basic && status}
              {!basic && controls}
              {!basic && tools}
            </TunePanel>
          </>
        )}
        {after}
      </>
    )
  return (
    <div className="relative z-20 space-y-1.5 border-b border-line px-4 py-2 text-small">
      {/* where it stands, and how ready (compliance, resources, risks) */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${!known ? 'bg-fill text-fg-1' : bad ? 'bg-fail/10 text-fail-text' : 'bg-ok/10 text-ok-text'}`}
        >
          <span className={`size-1.5 rounded-full ${!known ? 'bg-fg-3' : bad ? 'bg-fail' : 'bg-ok'}`} />
          {verdict}
        </span>
        <span className="inline-flex items-center gap-2 text-fg-2">
          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-fill-strong">
            <span
              className="block h-full rounded-full bg-ok transition-[width] duration-500"
              style={{ width: `${pct}%` }}
            />
          </span>
          <span>
            <b className="font-semibold text-fg-1">{pct}%</b> done · {f.done}/{f.total}
          </span>
        </span>
        <span className="text-fg-3">
          <b className="font-semibold text-fg-1">{f.points}</b> pt left{f.guessed ? ` (${f.guessed} guessed)` : ''} ·
          lands <b className="font-semibold text-fg-1">~{fmt(f.at)}</b>
          {target ? ` · due ${fmt(target)}` : ''}
        </span>
        {status && <span className="ml-auto max-xl:hidden">{status}</span>}
        {pr && (
          <span className="ml-auto inline-flex items-center gap-2 text-meta text-fg-3">
            <Tip
              text={
                pr.lead
                  ? 'You lead it: the plan may propose a new vision, applied when you accept it'
                  : `Led by ${pr.leadName ?? 'someone else'}: the plan only adds tickets to it`
              }
            >
              <a
                href={pr.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-fg-2 hover:text-fg-1"
              >
                {pr.lead ? 'You lead it' : 'Adds tickets only'}
                <ExternalLink className="size-3" />
              </a>
            </Tip>
            <ActBtn
              variant="bare"
              icon={RefreshCw}
              iconClass="size-3"
              run={() => api(`/plans/${p.id}/sync`, {}) as Promise<Plan>}
              onDone={(r) => remember(`/plans/${p.id}`, r)}
              tip={`Synced ${new Date(pr.syncedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`}
              className="inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5 font-medium text-fg-2 hover:bg-hover disabled:opacity-50"
            >
              Sync
            </ActBtn>
          </span>
        )}
      </div>
      {/* how much to show, and what the forecast rests on */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Tabs
          size="sm"
          as="tab"
          label="How much to show"
          value={level ?? 'streams'}
          onChange={onLevel}
          options={[
            { id: 'board', label: 'Board', title: 'The goal, its streams and the plans around it' },
            { id: 'overview', label: 'Overview', title: 'Every stream as one line of progress' },
            { id: 'streams', label: 'Streams', title: 'Each stream with its tickets along it' },
            { id: 'tickets', label: 'Tickets', title: 'Every ticket by name' },
          ]}
        />
        <span className="xl:hidden">
          <TunePanel>
            {status}
            {controls}
            {tools}
          </TunePanel>
        </span>
        <div className="contents max-xl:hidden">
          {controls}
          {tools && <span className="ml-auto">{tools}</span>}
        </div>
      </div>
    </div>
  )
}
