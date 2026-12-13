// Plans, the product manager's workspace: a brief, broken down with an agent while you watch. The chat on the left; on
// the right one map of the project (PlanStream): where it stands, what is done, going on, still to refine, and the
// angles not explored yet, faint, one click from the planner. Not another Linear: the tickets themselves live there.
// The parts are in src/plans/: this file is the list of plans and the choice between them; one plan is plans/view.tsx.
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Btn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { useApi } from '../query.ts'
import { Settled } from '../ui/Settled.tsx'
import { NewPlan } from '../plans/list.tsx'
import type { Summary, Toast } from '../plans/shared.tsx'
import { PlanView } from '../plans/view.tsx'

export function PlansWorkspace({ toast }: { toast: Toast }) {
  const list = useApi<{ plans: Summary[] }>('/plans') // a saved plan refreshes it at once (live.ts)
  const [open, setOpen] = useState<string | 'new' | undefined>(() => new URLSearchParams(location.search).get('plan') ?? undefined)
  const plans = useMemo(() => list.data?.plans ?? [], [list.data])
  const current = open ?? (list.data ? (plans[0]?.id ?? 'new') : undefined)
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      {/* no room for the list beside the plan (a narrow window): the same choice as one line on top */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line p-2 md:hidden">
        <select aria-label="Plan" value={current ?? ''} onChange={(e) => setOpen(e.target.value)} className="field min-w-0 flex-1 text-small">
          <option value="new">New plan</option>
          {plans.map((x) => <option key={x.id} value={x.id}>{x.title}{x.creating ? ' · creating its tickets' : x.busy ? (x.count ? ' · replanning' : ' · drafting') : ''}</option>)}
        </select>
        <Btn variant="outline" size="sm" icon={Plus} label="New plan" onClick={() => setOpen('new')}>New</Btn>
      </div>
      <nav aria-label="Plans" className="hidden w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-2 md:flex">
        <Button variant="bare" onClick={() => setOpen('new')} className={`flex items-center gap-2 rounded-ctl px-2.5 py-2 text-small font-medium ${current === 'new' ? 'sel' : 'text-accent-text hover:bg-hover'}`}><Plus className="size-4" />New plan</Button>
        {plans.map((x) => (
          <Button variant="bare" key={x.id} onClick={() => setOpen(x.id)} className={`rounded-ctl px-2.5 py-2 text-left ${current === x.id ? 'sel' : 'hover:bg-hover'}`}>
            <span className="flex items-center gap-1.5 text-small font-medium text-fg-1">{(x.busy || x.creating) && <Spinner size="xs" className="text-run-text" />}<span className="truncate">{x.title}</span></span>
            {/* what it is doing now, in words, where its counts are: the spinner alone said busy, not with what */}
            {(x.busy || x.creating) && current !== x.id ? <span className="block text-micro text-run-text">{x.creating ? 'Creating its tickets…' : x.count ? 'Replanning…' : 'Drafting…'}</span>
              : <span className="block text-micro text-fg-3">{x.count} items{x.made ? ` · ${x.made} in Linear` : ''} · {x.method}</span>}
          </Button>
        ))}
      </nav>
      {current === 'new' ? <NewPlan onMade={setOpen} toast={toast} /> : current ? <Settled fill key={current}><PlanView id={current} toast={toast} /></Settled> : null}
    </div>
  )
}
