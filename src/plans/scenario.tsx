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
import { DAY, type SetPlan, type Toast } from './shared.tsx'

/**
 * The scenario being tried, over the map: how many moves, when the plan lands now and by how much that changed,
 * whether it fits the appetite, what was cut, and what Linear would get. Details opens the full impact; Discard takes
 * all of them out, Apply makes them (and, asked twice, writes Linear).
 */
type Applied = { plan: Plan; results: { identifier?: string; ok: boolean; error?: string }[] }
export function ScenarioBar({ p, whatIf, people, pace, toast, onSet, gh }: { p: Plan; whatIf: Plan; people: number; pace: number; toast: Toast; onSet: (ops: Op[]) => void; gh?: boolean }) {
  const ops = p.scenario?.ops ?? []
  // on GitHub the moves change the plan alone (the server writes nothing to Linear for it): no writes to confirm or list
  const i = ((x) => (gh ? { ...x, writes: [] } : x))(impact(p, whatIf, people, pace))
  const [open, setOpen] = useState(false)
  const applied = (r: Applied) => {
    remember(`/plans/${p.id}`, r.plan)
    const bad = r.results.filter((x) => !x.ok)
    toast(bad.length ? `Applied; Linear refused ${bad.map((x) => `${x.identifier}: ${x.error}`).join('; ')}` : `Applied${r.results.length ? `: ${r.results.length} Linear issue${r.results.length === 1 ? '' : 's'} updated` : ''}`, bad.length ? 'error' : 'ok')
  }
  const apply = { variant: 'primary', size: 'sm', icon: Check, disabled: p.busy, tip: p.busy ? 'It is still drafting' : undefined, onDone: applied, className: 'overflow-hidden' } as const
  const days = i.days, d = Math.abs(days)
  // a first draft: there is no plan yet to be earlier or later than, only when it would land
  const first = !p.nodes.some((n) => n.kind !== 'goal')
  const landing = new Date(Date.now() + i.endAfter * 7 * DAY).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const when = first ? 'lands' : days === 0 ? 'lands the same day' : `lands ${d} day${d === 1 ? '' : 's'} ${days < 0 ? 'earlier' : 'later'}`
  return (
    <div className="border-b border-line bg-accent-soft/50 px-4 py-2 text-small animate-[detail-in_200ms_var(--ease-out)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Tip text={p.scenario?.why} off={!p.scenario?.why} focusable className="inline-flex items-center gap-1.5 font-semibold text-accent-text"><Sparkles className="size-3.5" />Draft: {ops.length} change{ops.length === 1 ? '' : 's'}</Tip>
        <span className={first ? 'text-fg-2' : days < 0 ? 'font-medium text-ok-text' : days > 0 ? 'font-medium text-wait-text' : 'text-fg-2'}>{first ? `lands ~${landing}` : `${when} (~${landing})`}</span>
        {first && <span className="basis-full text-fg-2 sm:basis-auto">A first draft. Two steps from here: Apply puts it in the plan, then Create in Linear sends it there. Ask below for changes first if you like.</span>}
        {i.fitsAfter !== undefined && <span className={i.fitsAfter ? 'text-ok-text' : 'text-fail-text'}>{i.fitsAfter ? (i.fitsBefore ? 'fits the appetite' : 'now fits the appetite') : 'over the appetite'}</span>}
        {i.cut.length > 0 && <span className="text-fg-2">{i.cut.length} cut ({i.cut.reduce((a, x) => a + x.points, 0)} pt)</span>}
        {i.later.length > 0 && <span className="text-wait-text">{i.later.length} finish later</span>}
        {i.writes.length > 0 && <span className="text-fg-2">{i.writes.length} Linear change{i.writes.length === 1 ? '' : 's'}</span>}
        <Button variant="bare" onClick={() => setOpen(!open)} aria-expanded={open} className="text-meta font-medium text-accent-text hover:underline">{open ? 'Hide details' : 'Details'}</Button>
        <span className="ml-auto inline-flex items-center gap-1.5">
          <Button variant="bare" onClick={() => void onSet([])} className="rounded-ctl px-2 py-1 text-meta font-medium text-fg-2 hover:bg-hover hover:text-fail-text">Discard</Button>
          {i.writes.length
            ? <Confirm {...apply} confirm={`Confirm: write ${i.writes.length} to Linear`} run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}>Apply to the plan</Confirm>
            : <ActBtn {...apply} run={() => api(`/plans/${p.id}/scenario/apply`, {}) as Promise<Applied>}>Apply to the plan</ActBtn>}
        </span>
      </div>
      {open && (
        <div className="mt-2 grid gap-3 border-t border-accent/15 pt-2 text-meta md:grid-cols-3">
          <div><p className="label mb-1 text-fg-4">Finishing later</p>{i.later.length ? <ul className="space-y-0.5">{i.later.slice(0, 8).map((x) => <li key={x.id} className="text-fg-2"><b className="font-medium text-fg-1">{x.title}</b> +{x.days}d{x.because && <span className="text-fg-3"> · waits for {x.because}</span>}</li>)}</ul> : <p className="text-fg-3">Nothing</p>}</div>
          <div><p className="label mb-1 text-fg-4">Cut and back</p>{i.cut.length || i.back.length ? <ul className="space-y-0.5">{i.cut.map((x) => <li key={x.id} className="text-fg-2">− {x.title} <span className="text-fg-4">{x.points} pt</span></li>)}{i.back.map((x) => <li key={x.id} className="text-fg-2">+ {x.title} <span className="text-fg-4">{x.points} pt</span></li>)}</ul> : <p className="text-fg-3">Nothing</p>}</div>
          <div><p className="label mb-1 text-fg-4">In Linear, on Apply</p>{i.writes.length ? <ul className="space-y-0.5">{i.writes.map((x) => <li key={x.id} className="text-fg-2"><span className="font-mono text-fg-1">{x.identifier}</span> {x.changes.join(', ')}</li>)}</ul> : <p className="text-fg-3">Nothing: these are only in the plan</p>}</div>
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
      <div className="max-h-40 overflow-y-auto rounded-ctl bg-surface-1 px-3 py-2"><Md text={p.vision!} className="!text-small" /></div>
      <div className="flex items-center gap-2">
        {p.project?.lead && <Confirm variant="primary" size="sm" confirm="Confirm: update it in Linear" run={() => api(`/plans/${p.id}/vision`, {}) as Promise<Plan>} onDone={(r) => { remember(`/plans/${p.id}`, r); toast('The project’s vision is updated in Linear') }}>Update it in Linear</Confirm>}
        <Button variant="bare" onClick={() => set({ vision: '' })} className="rounded-ctl px-2.5 py-1 text-small text-fg-3 hover:text-fg-1">Discard</Button>
      </div>
    </div>
  )
}
