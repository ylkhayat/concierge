// A workspace's planning rules (a plan's Change panel, shared by the workspace's plans): where the planner's new tickets
// land, which priorities it may set, how long a ticket's name may be, and whether it estimates. They shape what the
// planner is told, what it may draft, and what is created in Linear; and a plan is checked against them, so tickets
// made before a rule changed can be brought in line (through the draft: nothing changes in Linear until Apply).
import type { Plan, PlanNode } from './planOps.ts'
import { config } from './store.ts'

export type Rules = {
  status: 'auto' | 'backlog' | 'triage' | 'unstarted' // auto: Triage when it isn't sure (needs refinement), else Backlog
  priorities: (1 | 2 | 3 | 4)[] // the ones it may set (Linear's: urgent, high, medium, low)
  titleMax: number // characters in a ticket's name
  estimates: boolean // it sizes tickets in points, and they go to Linear
}
export const DEFAULT_RULES: Rules = { status: 'auto', priorities: [2, 3, 4], titleMax: 70, estimates: true }
export const PRIORITY_NAME = { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' } as const

/** A workspace's rules (its GitHub owner), each unset one at its default. */
export function rulesFor(owner?: string): Rules {
  const set = (owner && config.planRules?.[owner]) || {}
  const r = { ...DEFAULT_RULES, ...set }
  const pr = [...new Set(r.priorities)].filter((x) => [1, 2, 3, 4].includes(x)).sort() as Rules['priorities']
  return {
    ...r,
    priorities: pr.length ? pr : DEFAULT_RULES.priorities,
    titleMax: Math.min(200, Math.max(30, Number(r.titleMax) || DEFAULT_RULES.titleMax)),
  }
}

/** The allowed priority nearest to one it may not set (a tie goes to the less urgent). */
export function allowedPriority(p: number | undefined, r: Rules): Rules['priorities'][number] | undefined {
  if (p === undefined || !p || r.priorities.includes(p as 1)) return p as Rules['priorities'][number] | undefined
  return [...r.priorities].sort((a, b) => Math.abs(a - p) - Math.abs(b - p) || b - a)[0]
}

/** Where a new ticket lands: by the rule, or (auto) Triage when it still needs refinement, else Backlog. */
export const statusFor = (n: Pick<PlanNode, 'refine'>, r: Rules): 'backlog' | 'triage' | 'unstarted' =>
  r.status === 'auto' ? (n.refine ? 'triage' : 'backlog') : r.status

/** What the planner is told about them, every turn. */
export function rulesNote(r: Rules): string {
  const pr = r.priorities.map((x) => `${PRIORITY_NAME[x]} (${x})`).join(', ')
  return [
    `Priorities you may set: ${pr}; never another (it would be moved to the nearest of these).`,
    `A ticket's name (its title): plain words saying what is done, at most ${r.titleMax} characters, never a person's name.`,
    r.estimates
      ? 'Estimate every ticket in points.'
      : 'Don\'t estimate: this workspace doesn\'t size tickets (no "estimate" on any op).',
    r.status === 'auto'
      ? 'Where a new ticket lands in Linear: Triage when you aren\'t sure of it (set "refine" with what is unclear), Backlog when you are. Set "refine" honestly.'
      : `New tickets land in ${r.status === 'unstarted' ? 'Todo' : r.status === 'triage' ? 'Triage' : 'Backlog'}.`,
  ].join('\n')
}

/** One of the planner's changes, kept within the rules: an allowed priority, no estimate where sizing is off. */
export function withinRules<T extends { op: string }>(o: T, r: Rules): T {
  const x = o as T & { priority?: number; estimate?: number; ops?: { op: string }[] }
  if ('priority' in x && x.priority !== undefined) x.priority = allowedPriority(x.priority, r)
  if (!r.estimates && 'estimate' in x) delete x.estimate
  if (x.op === 'propose' && Array.isArray(x.ops)) x.ops = x.ops.map((y) => withinRules(y, r))
  return o
}

export type Off = { id: string; title: string; why: 'priority' | 'status' | 'title'; now: string; want: string }
/** The plan's tickets in Linear that don't follow the rules (made before a rule changed, or by hand). */
export function offRules(p: Pick<Plan, 'nodes'>, r: Rules): Off[] {
  const out: Off[] = []
  for (const n of p.nodes) {
    if (!n.created || (n.kind !== 'ticket' && n.kind !== 'epic')) continue
    const done = n.state?.type === 'completed' || n.state?.type === 'canceled'
    if (done) continue
    const pr = allowedPriority(n.priority, r)
    if (n.priority && pr !== n.priority)
      out.push({ id: n.id, title: n.title, why: 'priority', now: PRIORITY_NAME[n.priority], want: PRIORITY_NAME[pr!] })
    // a ticket waiting to be picked up, in a status the rule doesn't put it in (started work is left alone)
    if (n.state && ['triage', 'backlog', 'unstarted'].includes(n.state.type)) {
      const want = statusFor(n, r)
      if (n.state.type !== want && !(r.status === 'auto' && n.state.type === 'unstarted'))
        out.push({
          id: n.id,
          title: n.title,
          why: 'status',
          now: n.state.name,
          want: want === 'unstarted' ? 'Todo' : want === 'triage' ? 'Triage' : 'Backlog',
        })
    }
    if (n.title.length > r.titleMax)
      out.push({
        id: n.id,
        title: n.title,
        why: 'title',
        now: `${n.title.length} characters`,
        want: `at most ${r.titleMax}`,
      })
  }
  return out
}

// ponytail: the one check, run with `node --experimental-strip-types server/planRules.ts`
if (typeof process !== 'undefined' && import.meta.url === `file://${process.argv[1]}`) {
  const r: Rules = { ...DEFAULT_RULES }
  console.assert(allowedPriority(1, r) === 2 && allowedPriority(3, r) === 3, 'priority')
  console.assert(allowedPriority(1, { ...r, priorities: [3, 4] }) === 3, 'nearest')
  console.assert(
    statusFor({ refine: 'unclear scope' }, r) === 'triage' && statusFor({}, r) === 'backlog',
    'auto status',
  )
  const off = offRules(
    {
      nodes: [
        {
          id: 'A-1',
          kind: 'ticket',
          title: 'x'.repeat(90),
          priority: 1,
          created: { id: 'u', url: '' },
          state: { name: 'Triage', type: 'triage' },
        },
        {
          id: 'A-2',
          kind: 'ticket',
          title: 'ok',
          priority: 3,
          created: { id: 'u', url: '' },
          state: { name: 'In Progress', type: 'started' },
        },
      ],
    },
    r,
  )
  console.assert(off.map((o) => o.why).join() === 'priority,status,title', 'off', off)
  console.assert(
    withinRules({ op: 'add', priority: 1, estimate: 3 }, { ...r, estimates: false }).priority === 2,
    'within',
  )
  console.log('plan rules ok')
}
