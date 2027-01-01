// What the parts of Planning (the plan view, its chat, board tools, the list) have in common: the kinds of box, two pickers, the forecast.
import { Check } from 'lucide-react'
import { useState } from 'react'
import type { Kind, Plan, PlanNode } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { planStream } from '../planStream.ts'
import { Pick } from '../ui/Pick.tsx'

export type Toast = import('../toast.ts').Say
// a change to a plan's own fields (its appetite in weeks; none: null)
export type SetPlan = (v: Omit<Partial<Plan>, 'appetite'> & { appetite?: number | null }) => void
export type Summary = {
  id: string
  title: string
  method: Plan['method']
  count: number
  made: number
  busy?: boolean
  creating?: boolean
  at: string
  /** still an idea (server/ideas.ts), with the start of its brief; the workspace it is for */
  idea?: import('../../server/ideas.ts').Idea
  brief?: string
  org?: string
  /** the repository its work is for (set on it, or read from its tickets), and how much of it its tracker does not have yet */
  repo?: string
  unsent?: number
  /** every tie that counts: said on it, or held by its tracker (server/planFlow.ts) */
  ties?: (import('../../server/planTies.ts').Tie & { from?: 'linear' | 'github'; why?: string })[]
  /** how far it is in its tracker, what it can do now, and the plans it waits for (an older server sends none) */
  standing?: import('../../server/planFlow.ts').Standing
  now?: import('../../server/planFlow.ts').Flow['now']
  waits?: string[]
  /** an initiative, or the initiative it is part of (server/initiative.ts); a project's appetite in weeks */
  kind?: 'initiative'
  within?: string
  weeks?: number
}

export const KIND: Record<Kind, { label: string; cls: string; w: number; h: number }> = {
  goal: { label: 'Goal', cls: 'bg-accent text-on-accent', w: 260, h: 64 },
  milestone: { label: 'Phase', cls: 'bg-run/15 text-run-text ring-1 ring-run/30', w: 230, h: 56 },
  epic: { label: 'Epic', cls: 'bg-accent/15 text-accent-text ring-1 ring-accent/30', w: 230, h: 56 },
  ticket: { label: 'Ticket', cls: 'bg-surface-1 text-fg-1 ring-1 ring-line shadow-e1', w: 220, h: 52 },
}
export const PRIORITY = ['', 'Urgent', 'High', 'Medium', 'Low']

// --- choosing, in the app's own look: a row of chips for a few options, an inline list for many -------------------
/** A few options in a row; the chosen one filled: the app's one picker (ui/Pick.tsx). */
export const Chips = <T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | undefined
  options: [T, string][]
  onChange: (v: T) => void
  label: string
}) => (
  <Pick label={label} value={value} options={options.map(([v, l]) => ({ value: v, label: l }))} onChange={onChange} />
)
/** Many options, as rows to pick from in place: a search box once it is long. */
export function InlineList({
  value,
  options,
  onPick,
  empty = 'Nothing to pick',
}: {
  value?: string
  options: { value: string; label: string; hint?: string }[]
  onPick: (v: string) => void
  empty?: string
}) {
  const [q, setQ] = useState('')
  const shown = options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="space-y-1 animate-[detail-in_160ms_var(--ease-snappy)]">
      {options.length > 6 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
          placeholder="Find"
          className="w-full rounded-ctl bg-hover px-2.5 py-1 text-small text-fg-1 outline-none placeholder:text-fg-4 focus:ring-1 focus:ring-accent/40"
        />
      )}
      <div className="max-h-55 space-y-0.5 overflow-y-auto">
        {shown.map((o) => (
          <Button
            variant="bare"
            key={o.value}
            onClick={() => onPick(o.value)}
            aria-current={o.value === value}
            className={`flex w-full items-center gap-2 rounded-ctl px-2 py-1.5 text-left transition-colors ${o.value === value ? 'bg-accent-soft' : 'hover:bg-hover'}`}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {o.value === value && <Check className="size-3.5 text-accent-text" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-small text-fg-1">{o.label}</span>
              {o.hint && <span className="block truncate text-micro text-fg-3">{o.hint}</span>}
            </span>
          </Button>
        ))}
        {!shown.length && <p className="px-2 py-1.5 text-small text-fg-3">{empty}</p>}
      </div>
    </div>
  )
}

export const DAY = 86_400_000
export const fmt = (d: number | string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
/** When the work left would be done: what's left in points over what the people on it finish a week. */
export function forecast(nodes: PlanNode[], people: number, pace: number, now = Date.now(), links: Plan['links'] = []) {
  // what is in scope (cut work under Later is not), and when it lands by the schedule (the people, their pace, the order
  // and the dependencies), as the map draws it
  const inPlan = new Set(planStream(nodes, links, people, pace).streams.flatMap((s) => s.slots.map((x) => x.id)))
  const tickets = nodes.filter((n) => n.kind === 'ticket' && inPlan.has(n.id))
  const left = tickets.filter((n) => n.state?.type !== 'completed')
  const known = tickets.filter((n) => n.estimate).map((n) => n.estimate!)
  const guess = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 2 // unestimated: the average of the rest
  const points = left.reduce((sum, n) => sum + (n.estimate ?? guess), 0)
  const weeks = planStream(nodes, links, people, pace).end
  return {
    done: tickets.length - left.length,
    total: tickets.length,
    points: Math.round(points),
    guessed: left.filter((n) => !n.estimate).length,
    weeks,
    at: now + weeks * 7 * DAY,
  }
}

/** How much of the plan the board shows: every stream as one line, its tickets as pebbles, or listed by name. */
export type Level = 'board' | 'overview' | 'streams' | 'tickets'

export type LinearProject = {
  id: string
  name: string
  targetDate?: string
  lead?: string
  mine: boolean
  url?: string
  description?: string
}
export type Org = import('../../server/orgs.ts').Org
