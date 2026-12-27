import { Check } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Stack } from '../design/layout/Stack.tsx'
import { Button } from '../design/Button.tsx'
import { anchorTo, hide, showAt } from '../design/pop.ts'
import { Tip } from '../design/Tip.tsx'
import { useBasic } from '../level.ts'
import { Tabs } from '../components/Tabs.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { Select } from '../design/Menu.tsx'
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
 * One "Plan" chip: where the plan stands (the five steps, as one rail), the forecast in three numbers,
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
          <Stack gap={1}>{settings}</Stack>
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
  tight,
}: {
  /** the views' switch is elsewhere (the lane's tab row, where the board is a tab of it) */
  noSwitch?: boolean
  /** the head has little room (tracks.ts): in Advanced the two switches are one menu of the same views */
  tight?: boolean
  lead?: ReactNode
  /** the "Plan" chip's own parts (the steps, the work cut) */ chip?: {
    stages: Stage[]
    onStep: (s: Stage) => void
    cut: { id: string; title: string }[]
    onRestore: (id: string) => void
    onSelect: (id: string) => void
  }
  /** at the end of the row */ after?: ReactNode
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
  const basic = useBasic()
  // the timeline's depth last looked at: coming back to it opens there
  const [depth, setDepth] = useState<Level>(level && level !== 'board' ? level : 'streams')
  const pr = p.project
  const people = p.people ?? Math.max(1, pr?.members ?? 1),
    pace = p.pace ?? 5
  const f = forecast(p.nodes, people, pace, Date.now(), p.links)
  const target = Date.parse(pr?.targetDate ?? '') || undefined
  const pct = f.total ? Math.round((100 * f.done) / f.total) : 0
  // (one line each, the name at its start and the control at its end, all the controls one width)
  const line = 'flex min-h-row-sm w-full items-center justify-between gap-3 text-fg-2'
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
        <b className="min-w-12 text-center font-semibold tabular-nums text-fg-1">{v}</b>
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
      <Tip text="How much time the work is worth: the plan fits its scope into it" className="w-full">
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
    </>
  )
  // the stage bar, the three views and Tune, in one row of a fixed height; the verdict is in the head
  return (
    <>
      {!noSwitch && tight && !basic && (
        // the same views as the two switches below, in one menu: side by side they took the room of the plan's name
        <Select
          size="sm"
          label="What to look at"
          value={prdOn ? 'prd' : level === 'board' ? 'board' : depth}
          onChange={(v) => {
            if (v === 'prd') return void (!prdOn && onPrd())
            if (prdOn) onPrd()
            if (v !== 'board') setDepth(v)
            onLevel(v)
          }}
          options={[
            { value: 'prd', label: 'Agreement', hint: 'What product and engineering agreed' },
            { value: 'board', label: 'Board', hint: 'The goal, its streams and the plans around it' },
            { value: 'overview', label: 'Overview', group: 'Timeline' },
            { value: 'streams', label: 'Streams', group: 'Timeline' },
            { value: 'tickets', label: 'Tickets', group: 'Timeline' },
          ]}
        />
      )}
      {!noSwitch && !(tight && !basic) && (
        <>
          {/* three things, not five: what was agreed, the plan as a map, the plan in time. Overview, Streams and
              Tickets are depths of the one timeline, so they are its own switch, beside it and only then */}
          <Tabs
            size="md"
            as="tab"
            label="What to look at"
            value={prdOn && !basic ? 'prd' : level === 'board' ? 'board' : 'time'}
            onChange={(v) => {
              if (v === 'prd') return void (!prdOn && onPrd())
              if (prdOn) onPrd()
              onLevel(v === 'board' ? 'board' : basic ? 'tickets' : depth)
            }}
            options={[
              ...(basic
                ? []
                : [{ id: 'prd' as const, label: 'Agreement', title: 'What product and engineering agreed' }]),
              { id: 'board', label: 'Board', title: 'The goal, its streams and the plans around it' },
              { id: 'time', label: basic ? 'Tickets' : 'Timeline', title: 'The work over the weeks' },
            ]}
          />
          {!basic && (
            <span className={prdOn || level === 'board' ? 'invisible' : ''} aria-hidden={prdOn || level === 'board'}>
              <Segmented
                size="sm"
                label="How much of the timeline"
                value={depth}
                onChange={(v) => {
                  setDepth(v as Level)
                  onLevel(v as Level)
                }}
                options={[
                  { id: 'overview', label: 'Overview' },
                  { id: 'streams', label: 'Streams' },
                  { id: 'tickets', label: 'Tickets' },
                ]}
              />
            </span>
          )}
        </>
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
}
