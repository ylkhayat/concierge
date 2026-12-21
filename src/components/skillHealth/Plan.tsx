// Analyse's plan, in the Change column: one line saying what is possible a month and which axes are weakest, then the
// steps, best first (saving a month × confidence), one line each with its figure and the axis it raises. A step with
// edits opens them in place (Take or Skip, the same review); one about Concierge's own cost opens the setting that moves
// it, with what it costs now; the rest open their why in place.
import { useState } from 'react'
import { ArrowUpRight, Check, ChevronRight } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { ListRow } from '../../next/kit/Row.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Tip } from '../../design/Tip.tsx'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import type { Plan as PlanT, PlanStep } from '../../../server/skillPlan.ts'
import { AXES } from '../../../server/skillScore.ts'
import { DiffReview } from './DiffReview.tsx'
import { Summary, usd } from './Cost.tsx'
import { useHealthAct } from './SkillHealth.tsx'

const pct = (x: number) => `${Math.round(x * 100)}%`
const axisName = (id?: string) => AXES.find((a) => a.id === id)?.label ?? ''
const openSetting = (page: string) => dispatchEvent(new CustomEvent('concierge:settings', { detail: page }))

export function Plan({ d }: { d: HealthDetail }) {
  const p = d.proposal!
  const plan = p.plan as PlanT
  const [open, setOpen] = useState<string>()
  const named = new Set(plan.steps.flatMap((s) => s.hunks))
  const rest = p.hunks.filter((h) => h.tag !== 'keep' && !named.has(h.id)).map((h) => h.id)
  const head = (
    <span className="nums">
      {plan.monthlyUsd > 0 && <span className="font-medium text-fg-1">~{usd(plan.monthlyUsd)}/month possible</span>}
      {plan.monthlyUsd > 0 && plan.weakest.length > 0 && ' · '}
      {plan.weakest.length > 0 && `weakest: ${plan.weakest.map(axisName).join(', ')}`}
    </span>
  )
  return (
    <div>
      {p.summary ? (
        <Summary text={p.summary} lead={head} />
      ) : (
        <p className="flex h-ctl-sm items-center text-small">{head}</p>
      )}
      {plan.steps.map((s) => (
        <Step key={s.id} d={d} s={s} open={open === s.id} onOpen={() => setOpen(open === s.id ? undefined : s.id)} />
      ))}
      {rest.length > 0 && (
        <Step
          d={d}
          s={{ id: 'rest', kind: 'edit', title: 'Other edits', confidence: 0, hunks: rest }}
          open={open === 'rest'}
          onOpen={() => setOpen(open === 'rest' ? undefined : 'rest')}
        />
      )}
    </div>
  )
}

function Step({ d, s, open, onOpen }: { d: HealthDetail; s: PlanStep; open: boolean; onOpen: () => void }) {
  const pointer = s.kind === 'pointer' && s.go
  if (s.applied && !s.applied.undone) return <Applied d={d} s={s} />
  return (
    <div>
      <ListRow
        size="sm"
        current={open}
        lead={
          pointer ? (
            <ArrowUpRight className="size-3.5 text-fg-3" aria-hidden />
          ) : (
            <ChevronRight
              className={`size-3.5 text-fg-3 transition-transform ${open ? 'rotate-90' : ''}`}
              aria-hidden
            />
          )
        }
        {...{
          title: (
            <Tip
              focusable
              className="min-w-0"
              text={[s.title, s.where, s.why, s.risk && `Risk: ${s.risk}`].filter(Boolean).join('\n')}
            >
              <span className={`min-w-0 truncate ${s.id === 'rest' ? 'text-fg-2' : 'text-fg-1'}`}>{s.title}</span>
            </Tip>
          ),
        }}
        // (an empty hint takes the room left, so the axis, the confidence and the figure keep their widths)
        hint={null}
        slots={[
          { w: 88, node: <Aim s={s} /> },
          {
            w: 40,
            node:
              s.kind === 'edit' && s.id !== 'rest' ? (
                <Tip focusable text="How sure the analysis is">
                  <span className="nums text-fg-3">{pct(s.confidence)}</span>
                </Tip>
              ) : undefined,
          },
          { w: 88, node: <Figure s={s} /> },
        ]}
        onClick={pointer ? () => openSetting(pointer.page) : onOpen}
        label={s.title}
      />
      {open && !pointer && (
        <div className="pt-1 pb-2">
          {s.hunks.length ? (
            <DiffReview d={d} only={s.hunks} />
          ) : (
            <p className="max-w-col-w pl-6 text-small text-fg-2">
              {s.why ?? s.title}
              {s.none && <span className="block text-fg-3">No edit: {s.none}</span>}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** A step Concierge applied itself (the start prompt's trim): what it took out, and Undo in the axis's place. */
function Applied({ d, s }: { d: HealthDetail; s: PlanStep }) {
  const undo = useHealthAct('undo', { key: d.key, id: s.id })
  const a = s.applied!
  return (
    <ListRow
      size="sm"
      lead={<Check className="size-3.5 text-ok-text" aria-hidden />}
      {...{
        title: (
          <Tip
            focusable
            className="min-w-0"
            text={`Taken out of every ${a.kind} run: never used by them. One they ask for often comes back by itself`}
          >
            <span className="min-w-0 truncate text-fg-1">Removed: {a.words}</span>
          </Tip>
        ),
      }}
      hint={null}
      slots={[
        {
          w: 88,
          node: (
            <Button variant="ghost" size="sm" act={undo} why="none" tip={undo.error ?? 'Put them back'}>
              Undo
            </Button>
          ),
        },
        { w: 40, node: undefined },
        { w: 88, node: <Figure s={s} /> },
      ]}
      label={`Removed: ${a.words}`}
    />
  )
}

/** The axis a step raises and by about how much (a weak one in the brighter tone); a pointer: the setting it opens. */
function Aim({ s }: { s: PlanStep }) {
  if (s.go) return <span className="truncate text-fg-3">{s.go.label}</span>
  if (!s.axis) return null
  return (
    <Tip
      focusable
      text={
        s.gain
          ? `Estimated with the score's own rules: ${(s.raises ?? [{ axis: s.axis, gain: s.gain }]).map((r) => `${axisName(r.axis)} +${r.gain}`).join(', ')}`
          : 'The axis it aims at'
      }
    >
      <span className={`nums whitespace-nowrap ${s.raises?.length || s.kind === 'axis' ? 'text-fg-1' : 'text-fg-3'}`}>
        {axisName(s.axis)}
        {s.gain ? ` +${s.gain}` : ''}
      </span>
    </Tip>
  )
}

/** A step's figure: what it saves a month (measured or estimated), or what Concierge's own part costs now (measured). */
function Figure({ s }: { s: PlanStep }) {
  if (s.id === 'rest') return <span className="nums text-fg-3">{s.hunks.length}</span>
  if (s.spent)
    return (
      <Tip
        focusable
        text={`Measured: ${usd(s.spent.perRunUsd)} a run, ${pct(s.spent.share)} of its cost. Not the skill's text: the setting moves it`}
      >
        <span className="nums inline-flex items-center gap-1.5 text-fg-1">
          <Dot tone="ok" />
          {usd(s.spent.monthlyUsd)}/mo
        </span>
      </Tip>
    )
  const v = s.saving
  if (!v || v.monthlyUsd < 0.5) return <span className="nums text-fg-4">–</span>
  return (
    <Tip focusable text={`${v.basis === 'measured' ? 'Measured' : 'Estimated'}: ${v.how}`}>
      <span className="nums inline-flex items-center gap-1.5 text-fg-1">
        <Dot tone={v.basis === 'measured' ? 'ok' : 'idle'} />
        {v.basis === 'estimated' ? '~' : ''}−{usd(v.monthlyUsd)}/mo
      </span>
    </Tip>
  )
}
