// A workspace's planning rules (server: planRules.ts), shown in Settings → Planning and in a plan's Change panel.
import { useEffect, useRef, useState } from 'react'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Button.tsx'
import { api } from '../lib.ts'
import { Pick } from '../ui/Pick.tsx'

type Toast = (m: string, tone?: 'ok' | 'error') => void
const PRIORITY = ['', 'Urgent', 'High', 'Medium', 'Low']
type PlanRules = {
  status: 'auto' | 'backlog' | 'triage' | 'unstarted'
  priorities: (1 | 2 | 3 | 4)[]
  titleMax: number
  estimates: boolean
}
/**
 * The workspace's planning rules (server: planRules.ts), shared by all its plans: where new tickets land, which
 * priorities the planner may set, how long a ticket's name may be, whether it estimates. A change re-checks the plan.
 */
export function PlanningRules({ owner, toast, onChange }: { owner: string; toast: Toast; onChange?: () => void }) {
  const [r, setR] = useState<PlanRules>()
  useEffect(() => {
    api(`/plan-rules?owner=${encodeURIComponent(owner)}`).then(setR, () => {})
  }, [owner])
  // a change shows at once and is kept when the server says so; when it refuses, the rules go back and the reason is said
  // under them. (A second change while one is under way is not started: its picker answers when the first is done.)
  const before = useRef<PlanRules>(undefined)
  const keep = useAct(
    (patch: Partial<PlanRules>) => api('/plan-rules', { owner, rules: patch }) as Promise<PlanRules>,
    {
      apply: (x) => {
        setR(x)
        onChange?.()
      },
      onError: () => setR(before.current),
    },
  )
  if (!r) return null
  const save = (patch: Partial<PlanRules>, said: string) => {
    if (keep.pending) return
    before.current = r
    setR({ ...r, ...patch })
    void keep.elsewhere(toast, said)(patch)
  }
  const pick = (x: 1 | 2 | 3 | 4) => {
    const next = (
      r.priorities.includes(x) ? r.priorities.filter((y) => y !== x) : [...r.priorities, x].sort()
    ) as PlanRules['priorities']
    if (!next.length) return toast('Keep at least one priority', 'error')
    save({ priorities: next }, `The planner may set ${next.map((y) => PRIORITY[y]).join(', ')}`)
  }
  const head = (t: string, hint?: string) => (
    <p className="mb-1">
      <span className="font-semibold uppercase tracking-label text-fg-4">{t}</span>
      {hint && <span className="ml-1.5 text-fg-4">{hint}</span>}
    </p>
  )
  return (
    <div className="space-y-2.5 text-meta">
      <p className="text-fg-3">
        Rules for every <b className="text-fg-2">{owner}</b> plan
      </p>
      <div>
        {head('New tickets land in', r.status === 'auto' ? 'Triage when unsure, Backlog when sure' : undefined)}
        <Pick
          label="New tickets land in"
          value={r.status}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'backlog', label: 'Backlog' },
            { value: 'triage', label: 'Triage' },
            { value: 'unstarted', label: 'Todo' },
          ]}
          onChange={(v) =>
            save(
              { status: v },
              `New tickets: ${v === 'auto' ? 'Triage when unsure, Backlog when sure' : v === 'unstarted' ? 'Todo' : v[0].toUpperCase() + v.slice(1)}`,
            )
          }
        />
      </div>
      <div>
        {head('Priorities it may set', 'others move to the nearest')}
        <span className="flex flex-wrap gap-1">
          {([1, 2, 3, 4] as const).map((x) => (
            <Btn
              variant="bare"
              key={x}
              onClick={() => pick(x)}
              aria-pressed={r.priorities.includes(x)}
              why="none"
              className={`rounded-full px-2.5 py-0.5 text-small transition-colors ${r.priorities.includes(x) ? 'bg-accent-soft font-medium text-accent-text' : 'bg-fill text-fg-3 hover:text-fg-1'}`}
            >
              {PRIORITY[x]}
            </Btn>
          ))}
        </span>
      </div>
      <div>
        {head('Ticket names', 'plain words, no names')}
        <Pick
          label="Ticket names"
          value={r.titleMax <= 50 ? 50 : r.titleMax <= 70 ? 70 : 100}
          options={[
            { value: 50, label: 'Short · 50' },
            { value: 70, label: 'Medium · 70' },
            { value: 100, label: 'Long · 100' },
          ]}
          onChange={(v) => save({ titleMax: v }, `Ticket names: at most ${v} characters`)}
        />
      </div>
      <div>
        {head('Estimates')}
        <Pick
          label="Estimates"
          value={r.estimates ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'In points' },
            { value: 'off', label: 'None' },
          ]}
          onChange={(v) =>
            save({ estimates: v === 'on' }, v === 'on' ? 'The planner estimates tickets' : 'No estimates')
          }
        />
      </div>
      <Why>{keep.error}</Why>
    </div>
  )
}
