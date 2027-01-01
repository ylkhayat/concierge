import { Part, Row } from './panel.tsx'
import { Swap } from '../design/Swap.tsx'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { Tip } from '../design/Tip.tsx'
import { api } from '../lib.ts'
import { impact } from '../planDiff.ts'
import { remember } from '../query.ts'
import { type SetPlan, type Toast } from './shared.tsx'

/**
 * What changed in a plan since it was last sent, in the strip over the board: how many changes, by how much they move the
 * date, and in Details what finishes later, what was cut, and what its tracker gets when you send it.
 */
export function ChangesLine({
  p,
  whatIf,
  people,
  pace,
  where,
}: {
  p: Plan
  whatIf: Plan
  people: number
  pace: number
  /** its tracker's name */
  where: string
}) {
  const n = p.scenario?.ops.length ?? 0
  const i = impact(p, whatIf, people, pace)
  const [open, setOpen] = useState(false)
  const d = Math.abs(i.days)
  const when = i.days ? `lands ${d} day${d === 1 ? '' : 's'} ${i.days < 0 ? 'earlier' : 'later'}` : 'lands the same day'
  const waits = p.pending ?? []
  return (
    <div className="relative z-10 min-w-0 shrink text-small">
      <div className="flex min-w-0 items-center gap-x-3 overflow-hidden whitespace-nowrap">
        <Sparkles aria-hidden className="size-3.5 shrink-0 text-fg-3" />
        {/* (both: with no reason to say the tip has no box of its own, and the words are the line's part) */}
        <Tip text={p.scenario?.why} off={!p.scenario?.why} focusable className="strip-say">
          <span className="strip-say truncate">
            <span className="text-fg-1">
              {n} change{n === 1 ? '' : 's'}
            </span>
            <span className={`strip-when ${i.days <= 0 ? 'text-fg-3' : 'text-wait-text'}`}>, {when}</span>
          </span>
        </Tip>
        <Button
          variant="bare"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="shrink-0 text-meta font-medium text-fg-2 hover:text-fg-1 hover:underline"
        >
          <Swap on={open} alt="Hide details">
            Details
          </Swap>
        </Button>
      </div>
      {open && (
        // the changes' effects as parts of one panel, a line each, the change at the line's end
        <div className="absolute left-4 top-full z-20 mt-1 max-h-144 w-120 max-w-full overflow-y-auto rounded-ctl bg-surface-2 py-1 text-small shadow-e2">
          <Part first name="Finishing later" aside={i.later.length || undefined}>
            {i.later.length ? (
              i.later.slice(0, 8).map((x) => (
                <Row
                  key={x.id}
                  label={<span className="text-fg-1">{x.title}</span>}
                  under={x.because && `Waits for ${x.because}`}
                >
                  <span className="font-medium tabular-nums text-wait-text">+{x.days}d</span>
                </Row>
              ))
            ) : (
              <p className="text-fg-3">Nothing</p>
            )}
          </Part>
          <Part name="Cut and back" aside={i.cut.length + i.back.length || undefined}>
            {i.cut.length || i.back.length ? (
              <>
                {i.cut.map((x) => (
                  <Row key={x.id} label={<span className="text-fg-1">{x.title}</span>} hint="cut">
                    <span className="tabular-nums text-fg-3">−{x.points} pt</span>
                  </Row>
                ))}
                {i.back.map((x) => (
                  <Row key={x.id} label={<span className="text-fg-1">{x.title}</span>} hint="back">
                    <span className="tabular-nums text-ok-text">+{x.points} pt</span>
                  </Row>
                ))}
              </>
            ) : (
              <p className="text-fg-3">Nothing</p>
            )}
          </Part>
          <Part name={`For ${where}, when you send`} aside={waits.length || undefined}>
            {waits.length ? (
              waits.slice(0, 12).map((x) => (
                <Row key={`${x.kind}:${x.id}`} label={<span className="text-fg-1">{x.title}</span>}>
                  <span className="text-fg-2">{x.what.join(', ')}</span>
                </Row>
              ))
            ) : (
              <p className="text-fg-3">Nothing</p>
            )}
          </Part>
        </div>
      )}
    </div>
  )
}

/** A new vision the agent proposes for a project you lead: yours to apply to Linear, or to drop. */
export function VisionCard({ p, set, toast }: { p: Plan; set: SetPlan; toast: Toast }) {
  return (
    <div className="m-3 mb-0 space-y-2 rounded-card bg-accent-soft/60 p-3 ring-1 ring-accent/20">
      <p className="text-small font-semibold text-fg-1">A new vision for {p.project?.name ?? 'the project'}</p>
      <div className="max-h-40 overflow-y-auto rounded-ctl bg-surface-1 px-3 py-2">
        <Md text={p.vision!} className="!text-small" />
      </div>
      <div className="flex items-center gap-2">
        {p.project?.lead && (
          <Confirm
            variant="primary"
            size="sm"
            confirm="Confirm: update it in Linear"
            run={() => api(`/plans/${p.id}/vision`, {}) as Promise<Plan>}
            onDone={(r) => {
              remember(`/plans/${p.id}`, r)
              toast('The project’s vision is updated in Linear')
            }}
          >
            Update it in Linear
          </Confirm>
        )}
        <Button
          variant="bare"
          onClick={() => set({ vision: '' })}
          className="rounded-ctl px-2.5 py-1 text-small text-fg-3 hover:text-fg-1"
        >
          Discard
        </Button>
      </div>
    </div>
  )
}
