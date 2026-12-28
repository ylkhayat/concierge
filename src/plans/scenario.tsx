import { Stack } from '../design/layout/Stack.tsx'
import { Part, Row } from './panel.tsx'
import { Swap } from '../design/Swap.tsx'
import { Check, Sparkles } from 'lucide-react'
import { useState } from 'react'
import type { Op, Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { Tip } from '../design/Tip.tsx'
import { api } from '../lib.ts'
import { impact } from '../planDiff.ts'
import { remember } from '../query.ts'
import { type SetPlan, type Toast } from './shared.tsx'

/**
 * The scenario being tried, over the map: how many moves, when the plan lands now and by how much that changed,
 * whether it fits the appetite, what was cut, and what Linear would get. Details opens the full impact; Discard takes
 * all of them out, Apply makes them (and, asked twice, writes Linear).
 */
type Applied = { plan: Plan; results: { identifier?: string; ok: boolean; error?: string }[] }
/** One primary while a draft stands: it is in the page's head, the draft's line in the chat says the rest. */
export function ApplyDraft({
  p,
  whatIf,
  people,
  pace,
  toast,
  gh,
  quiet,
  short,
}: {
  p: Plan
  whatIf: Plan
  people: number
  pace: number
  toast: Toast
  gh?: boolean
  /** beside the page's Publish, which covers more: outlined, not the primary */
  quiet?: boolean
  /** a head with little room (tracks.ts `short`): one word, the rest in its tooltip, so the plan's name keeps its place */
  short?: boolean
}) {
  // Apply changes the plan alone: what its tracker gets waits for Write (server/planSync.ts; `pending` says the server
  // works that way: an older one still wrote on Apply, and is still asked twice)
  const writes = gh || p.pending ? 0 : impact(p, whatIf, people, pace).writes.length
  const applied = (r: Applied) => {
    remember(`/plans/${p.id}`, r.plan)
    const bad = r.results.filter((x) => !x.ok)
    toast(
      bad.length
        ? `Applied; Linear refused ${bad.map((x) => `${x.identifier}: ${x.error}`).join('; ')}`
        : `Applied${r.results.length ? `: ${r.results.length} Linear issue${r.results.length === 1 ? '' : 's'} updated` : ''}`,
      bad.length ? 'error' : 'ok',
    )
  }
  const apply = {
    variant: quiet ? 'outline' : 'primary',
    size: 'sm',
    icon: Check,
    disabled: p.busy,
    tip: p.busy ? 'It is still drafting' : short ? 'Put the draft in the plan' : undefined,
    onDone: applied,
    className: 'overflow-hidden',
  } as const
  const words = short ? 'Apply' : 'Apply to the plan'
  return writes ? (
    <Confirm
      {...apply}
      confirm={`Confirm: write ${writes} to Linear`}
      run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}
    >
      {words}
    </Confirm>
  ) : (
    <ActBtn {...apply} run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}>
      {words}
    </ActBtn>
  )
}

export function ScenarioBar({
  p,
  whatIf,
  people,
  pace,
  toast,
  onSet,
  gh,
  line,
  strip,
}: {
  p: Plan
  whatIf: Plan
  people: number
  pace: number
  toast: Toast
  onSet: (ops: Op[]) => void
  gh?: boolean
  /** one line in the chat column, its Apply and Discard in the page's head */ line?: boolean
  /** in the companion pane's strip (a fixed row of its own: strip.tsx): no border or padding of its own, it fills the row */
  strip?: boolean
}) {
  const ops = p.scenario?.ops ?? []
  // on GitHub the moves change the plan alone (the server writes nothing to Linear for it): no writes to confirm or list
  const i = ((x) => (gh || p.pending ? { ...x, writes: [] } : x))(impact(p, whatIf, people, pace))
  const [open, setOpen] = useState(false)
  const applied = (r: Applied) => {
    remember(`/plans/${p.id}`, r.plan)
    const bad = r.results.filter((x) => !x.ok)
    toast(
      bad.length
        ? `Applied; Linear refused ${bad.map((x) => `${x.identifier}: ${x.error}`).join('; ')}`
        : `Applied${r.results.length ? `: ${r.results.length} Linear issue${r.results.length === 1 ? '' : 's'} updated` : ''}`,
      bad.length ? 'error' : 'ok',
    )
  }
  const apply = {
    variant: 'primary',
    size: 'sm',
    icon: Check,
    disabled: p.busy,
    tip: p.busy ? 'It is still drafting' : undefined,
    onDone: applied,
    className: 'overflow-hidden',
  } as const
  const days = i.days,
    d = Math.abs(days)
  // a first draft: there is no plan yet to be earlier or later than, only when it would land
  const first = !p.nodes.some((n) => n.kind !== 'goal')
  const when = first
    ? 'lands'
    : days === 0
      ? 'lands the same day'
      : `lands ${d} day${d === 1 ? '' : 's'} ${days < 0 ? 'earlier' : 'later'}`
  return (
    <div
      className={
        strip
          ? 'relative z-10 min-w-0 shrink text-small'
          : line
            ? 'relative z-10 shrink-0 border-b border-line px-4 py-1.5 text-small'
            : 'relative z-10 border-b border-line bg-fill/60 px-4 py-2 text-small animate-[detail-in_200ms_var(--ease-out)]'
      }
    >
      <div
        className={
          line
            ? 'flex min-w-0 items-center gap-x-3 overflow-hidden whitespace-nowrap'
            : 'flex flex-wrap items-center gap-x-3 gap-y-1.5'
        }
      >
        {line ? (
          <>
            {/* one sentence, and one link */}
            <Sparkles aria-hidden className="size-3.5 shrink-0 text-fg-3" />
            {/* (both: with no reason to say the tip has no box of its own, and the words are the line's part) */}
            <Tip text={p.scenario?.why} off={!p.scenario?.why} focusable className="strip-say">
              <span className="strip-say truncate">
                <span className="text-fg-1">
                  {/* (a pane with little room says the count alone: the mark before it and Details after it say whose) */}
                  <span className="strip-lead">Draft of </span>
                  {ops.length} change{ops.length === 1 ? '' : 's'}
                </span>
                <span className={`strip-when ${first || days <= 0 ? 'text-fg-3' : 'text-wait-text'}`}>
                  {first ? ': Apply puts it in the plan' : `, ${when}`}
                </span>
              </span>
            </Tip>
          </>
        ) : (
          <>
            <Tip
              text={p.scenario?.why}
              off={!p.scenario?.why}
              focusable
              className="inline-flex items-center gap-1.5 font-semibold text-fg-1"
            >
              <Sparkles className="size-3.5" />
              Draft: {ops.length} change{ops.length === 1 ? '' : 's'}
            </Tip>
            {/* the date itself is in the bar above: said once */}
            {!first && (
              <span
                className={days > 0 ? 'font-medium text-wait-text' : days < 0 ? 'font-medium text-fg-1' : 'text-fg-2'}
              >
                {when}
              </span>
            )}
          </>
        )}
        {first && !line && (
          <span className={line ? 'min-w-0 truncate text-fg-2' : 'basis-full text-fg-2 @mid:basis-auto'}>
            {line
              ? 'A first draft: Apply puts it in the plan'
              : 'A first draft. Two steps from here: Apply puts it in the plan, then Send to Linear makes the tickets. Ask below for changes first if you like.'}
          </span>
        )}
        {!line && i.cut.length > 0 && (
          <span className="text-fg-2">
            {i.cut.length} cut ({i.cut.reduce((a, x) => a + x.points, 0)} pt)
          </span>
        )}
        {!line && i.later.length > 0 && <span className="text-wait-text">{i.later.length} finish later</span>}
        {!line && i.writes.length > 0 && (
          <span className="text-fg-2">
            {i.writes.length} Linear change{i.writes.length === 1 ? '' : 's'}
          </span>
        )}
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
        {!line && (
          <span className="ml-auto inline-flex items-center gap-1.5">
            <Button
              variant="bare"
              onClick={() => void onSet([])}
              className="rounded-ctl px-2 py-1 text-meta font-medium text-fg-2 hover:bg-hover hover:text-fail-text"
            >
              Discard
            </Button>
            {i.writes.length ? (
              <Confirm
                {...apply}
                confirm={`Confirm: write ${i.writes.length} to Linear`}
                run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}
              >
                Apply to the plan
              </Confirm>
            ) : (
              <ActBtn {...apply} run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}>
                Apply to the plan
              </ActBtn>
            )}
          </span>
        )}
      </div>
      {open && line && (
        // the draft's effects as parts of one panel, a line each, the change at the line's end
        <div className="absolute left-4 top-full z-20 mt-1 max-h-144 w-120 max-w-full overflow-y-auto rounded-ctl bg-surface-2 py-1 text-small shadow-e2">
          {!first && <p className="px-3 py-1 text-fg-2">Draft {when}</p>}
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
          <Part name={`${gh ? 'On GitHub' : 'In Linear'}, on Apply`} aside={i.writes.length || undefined}>
            {i.writes.length ? (
              i.writes.map((x) => (
                <Row key={x.id} label={<span className="font-mono text-fg-1">{x.identifier}</span>}>
                  <span className="text-fg-2">{x.changes.join(', ')}</span>
                </Row>
              ))
            ) : (
              <p className="text-fg-3">
                {p.pending
                  ? 'Nothing yet: Apply changes the plan, Publish sends it'
                  : 'Nothing: these are only in the plan'}
              </p>
            )}
          </Part>
        </div>
      )}
      {open && !line && (
        <div
          className={`absolute inset-x-0 top-full grid gap-3 border-b border-line bg-surface-2 px-4 py-3 text-meta shadow-e2 ${line ? '' : '@mid:grid-cols-3'}`}
        >
          <div>
            <p className="label mb-1 text-fg-4">Finishing later</p>
            {i.later.length ? (
              <Stack as="ul" gap={0.5}>
                {i.later.slice(0, 8).map((x) => (
                  <li key={x.id} className="text-fg-2">
                    <b className="font-medium text-fg-1">{x.title}</b> +{x.days}d
                    {x.because && <span className="text-fg-3"> · waits for {x.because}</span>}
                  </li>
                ))}
              </Stack>
            ) : (
              <p className="text-fg-3">Nothing</p>
            )}
          </div>
          <div>
            <p className="label mb-1 text-fg-4">Cut and back</p>
            {i.cut.length || i.back.length ? (
              <Stack as="ul" gap={0.5}>
                {i.cut.map((x) => (
                  <li key={x.id} className="text-fg-2">
                    − {x.title} <span className="text-fg-4">{x.points} pt</span>
                  </li>
                ))}
                {i.back.map((x) => (
                  <li key={x.id} className="text-fg-2">
                    + {x.title} <span className="text-fg-4">{x.points} pt</span>
                  </li>
                ))}
              </Stack>
            ) : (
              <p className="text-fg-3">Nothing</p>
            )}
          </div>
          <div>
            <p className="label mb-1 text-fg-4">{gh ? 'On GitHub' : 'In Linear'}, on Apply</p>
            {i.writes.length ? (
              <Stack as="ul" gap={0.5}>
                {i.writes.map((x) => (
                  <li key={x.id} className="text-fg-2">
                    <span className="font-mono text-fg-1">{x.identifier}</span> {x.changes.join(', ')}
                  </li>
                ))}
              </Stack>
            ) : (
              <p className="text-fg-3">
                {p.pending
                  ? 'Nothing yet: Apply changes the plan, Publish sends it'
                  : 'Nothing: these are only in the plan'}
              </p>
            )}
          </div>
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
