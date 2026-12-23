// The Skills view's overview, its health half: what waits on you (changes to review, held skills, what the runs and
// your messages suggest) and the weakest skills. Each row opens its skill's page; nothing is approved from here.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'
import { ListRow, SectionLabel } from '../../next/kit/Row.tsx'
import { Button, IconButton, Why } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Tip } from '../../design/Tip.tsx'
import type { HealthView } from '../../../server/skillHealthRun.ts'
import type { Advice } from '../../../server/skills.ts'
import { Held, kTok, useHealthAct } from './SkillHealth.tsx'
import { MiniRadar } from './Radar.tsx'
import { band, fitRows, waits, type HealthRow } from './join.ts'

const KIND = { new: 'New skill', modify: 'Change', remove: 'Remove' } as const
type Drafted = Advice & { change?: string }

/** The score cell of a row: the radar's glyph and the overall, the same width in every row (a dash when not checked). */
export function ScoreCell({ h }: { h?: HealthRow }) {
  if (!h?.score) return <span className="text-fg-4">–</span>
  const to = waits(h) ? h.proposal!.overallAfter : undefined
  return (
    <Tip
      focusable
      text={`Health ${h.score.overall} of 100${to !== undefined && to !== h.score.overall ? `, ${to} with the change` : ''}`}
    >
      <span className="flex items-center gap-1.5">
        <MiniRadar scores={h.score.axes} />
        <span className="nums w-6 text-right text-fg-1">{h.score.overall}</span>
      </span>
    </Tip>
  )
}

/**
 * A list that fills the height its section is given: as many rows as fit, and "N more" only for what truly doesn't;
 * "more" opens the rest in place, scrolling inside the section. The room is measured (one observer); the section's
 * height comes from the page's grid, not from the rows, so rows arriving move nothing. A section whose height is not
 * given (the page scrolls) shows ROWS.
 */
export function More({ rows }: { rows: ReactNode[] }) {
  const [all, setAll] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<{ h: number; row: number }>()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => {
      // (given: the section stands in a grid row that fills the window: data-fit on an ancestor)
      if (!el.closest('[data-fit]')) return setRoom(undefined)
      const row =
        parseFloat(getComputedStyle(el).getPropertyValue('--row-h')) ||
        (el.firstElementChild as HTMLElement | null)?.offsetHeight ||
        36
      setRoom((r) => (r && r.h === el.clientHeight && r.row === row ? r : { h: el.clientHeight, row }))
    }
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const fit = fitRows(rows.length, room?.h, room?.row ?? 36)
  const n = all ? rows.length : fit
  return (
    <div ref={box} className={`sk-fit min-h-0 flex-1 ${all ? 'overflow-y-auto' : 'overflow-hidden'}`}>
      {rows.slice(0, n)}
      {rows.length > fit && (
        <ListRow
          size="sm"
          title={<span className="text-fg-3">{all ? 'Fewer' : `${rows.length - n} more`}</span>}
          onClick={() => setAll(!all)}
        />
      )}
    </div>
  )
}

/**
 * What waits on you: held skills first (no run uses them until you answer), then the changes Concierge prepared, then
 * what the runs and your messages suggest. `names` gives each health row its name in the list.
 */
export function WaitsOnYou({
  hv,
  health,
  advice,
  drafted,
  draft,
  onPick,
}: {
  hv?: HealthView
  health: Map<string, HealthRow>
  advice: Advice[]
  drafted?: Drafted[]
  /** the control that drafts proposals from your messages (its own pending state) */
  draft: ReactNode
  onPick: (name: string) => void
}) {
  const [open, setOpen] = useState<number>()
  const changes = [...health].filter(([, h]) => waits(h))
  const asked = new Set(changes.map(([n]) => n))
  const tips = [...advice.filter((a) => a.kind !== 'remove' || a.skill), ...(drafted ?? [])].filter(
    (a) => !a.skill || !asked.has(a.skill),
  )
  const rows: ReactNode[] = [
    ...(hv?.held ?? []).map((h) => <Held key={`held:${h.name}`} name={h.name} why={h.why} shadowed={h.shadowed} />),
    ...changes.map(([name, h]) => {
      const p = h.proposal!
      return (
        <ListRow
          key={`change:${name}`}
          lead={<Dot tone="wait" />}
          title={name}
          hint={
            <span className="nums text-fg-3">
              {p.edits - p.rejected} edit{p.edits - p.rejected === 1 ? '' : 's'} · {kTok(p.tokensBefore)} →{' '}
              {kTok(p.tokensAfter)} tokens
            </span>
          }
          slots={[
            {
              w: 64,
              node: h.score && (
                <span className="nums text-fg-2">
                  {h.score.overall}
                  {p.overallAfter !== undefined && p.overallAfter !== h.score.overall && (
                    <span className="text-fg-3"> → {p.overallAfter}</span>
                  )}
                </span>
              ),
            },
          ]}
          onClick={() => onPick(name)}
        />
      )
    }),
    ...tips.map((a, i) => (
      <div key={`tip:${i}`}>
        <ListRow
          lead={<Sparkles className="size-3.5 text-fg-3" aria-hidden />}
          title={a.title}
          hint={<span className="text-fg-3">{KIND[a.kind]}</span>}
          current={open === i}
          onClick={() => (a.skill && !(a as Drafted).change ? onPick(a.skill) : setOpen(open === i ? undefined : i))}
        />
        {open === i && (
          <Stack gap={1} className="px-pane-pad pb-3 text-small">
            <p className="max-w-col-w text-fg-2">{a.why}</p>
            {(a as Drafted).change && (
              <p className="max-w-col-w whitespace-pre-wrap rounded-ctl bg-fill px-3 py-2 text-fg-1">
                {(a as Drafted).change}
              </p>
            )}
            {a.skill && (
              <div>
                <Button variant="ghost" size="sm" onClick={() => onPick(a.skill!)}>
                  Open {a.skill}
                </Button>
              </div>
            )}
          </Stack>
        )}
      </div>
    )),
  ]
  return (
    <section className="card sk-list">
      <SectionLabel count={hv ? rows.length : undefined} end={draft}>
        Waits on you
      </SectionLabel>
      <Slot
        fill
        state={!hv ? 'loading' : rows.length ? 'ready' : 'empty'}
        empty={<Empty quiet title="Nothing waits on you" />}
      >
        <More rows={rows} />
      </Slot>
    </section>
  )
}

/** The weakest skills by health, worst first, each with the rule that costs it most. */
export function Weakest({
  hv,
  health,
  onPick,
}: {
  hv?: HealthView
  health: Map<string, HealthRow>
  onPick: (name: string) => void
}) {
  const check = useHealthAct('check', { force: true })
  const worst = [...health]
    .filter(([, h]) => h.score && !h.removed)
    .sort(([, a], [, b]) => a.score!.overall - b.score!.overall)
  return (
    <section className="card sk-list">
      <SectionLabel
        end={
          <IconButton
            size="sm"
            icon={RefreshCw}
            label="Check every skill again"
            act={check}
            busy={check.pending || !!hv?.busy}
          />
        }
      >
        Weakest
      </SectionLabel>
      <Slot
        fill
        state={!hv ? 'loading' : worst.length ? 'ready' : 'empty'}
        empty={<Empty quiet title="No skill checked yet" />}
      >
        <More
          rows={worst.map(([name, h]) => (
            <ListRow
              key={name}
              lead={<Dot tone={band(h.score!.overall)} />}
              title={name}
              hint={h.top && <span className="text-fg-3">{h.top.rule}</span>}
              slots={[{ w: 56, node: <ScoreCell h={h} /> }]}
              onClick={() => onPick(name)}
            />
          ))}
        />
      </Slot>
      <Why>{check.error ?? hv?.error}</Why>
    </section>
  )
}
