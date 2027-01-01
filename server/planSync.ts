// The plan is where the work is planned; its tracker (Linear, or GitHub) is where it is written, when you say so.
// Every change is made in the plan first: a new ticket, a title, an estimate, a priority, who has it, where it sits,
// its state, a dependency, a tie to another plan. What the tracker does not have yet is "pending", worked out here
// from what each item was like when it was last written or read (`synced`, kept on the node), and one Write sends all
// of it (plans.ts). Reading the tracker never loses a change of yours: a field you changed since stays yours until it
// is written; a field you left alone takes the tracker's value.
// Pure: no state of its own.
import { LATER, type Plan, type PlanNode } from './planOps.ts'

/** An item as its tracker last had it, in the plan's own terms (parent: the plan's node id). */
export type Synced = {
  title: string
  description: string
  priority: number
  estimate: number
  parent: string
  assigneeId: string
  state: string
}
const FIELDS = ['title', 'description', 'priority', 'estimate', 'parent', 'assigneeId', 'state'] as const
type Field = (typeof FIELDS)[number]

export const snapOf = (n: PlanNode): Synced => ({
  title: n.title,
  description: n.description ?? '',
  priority: n.priority ?? 0,
  estimate: n.estimate ?? 0,
  parent: n.parent ?? '',
  assigneeId: n.assigneeId ?? '',
  state: n.state?.type ?? '',
})
/**
 * A description as the tracker has it, without what Concierge adds when it makes the ticket (the refinement note on
 * top, the estimate line at the end): the plan keeps those apart.
 */
export const rawDesc = (d: string | undefined | null) =>
  (d ?? '')
    .replace(/^\*\*Needs refinement:\*\*[^\n]*\n*/, '')
    .replace(/\n*Estimate: \d+(\.\d+)? points\s*$/, '')
    .trim()

const put = (n: PlanNode, f: Field, v: Synced[Field], stateName?: string) => {
  if (f === 'title') n.title = v as string
  else if (f === 'description') n.description = (v as string) || undefined
  else if (f === 'priority') n.priority = ((v as number) || undefined) as PlanNode['priority']
  else if (f === 'estimate') n.estimate = (v as number) || undefined
  else if (f === 'parent') n.parent = (v as string) || undefined
  else if (f === 'assigneeId') n.assigneeId = (v as string) || undefined
  else if (f === 'state') n.state = v ? { name: stateName ?? n.state?.name ?? String(v), type: v as string } : undefined
}
/**
 * The tracker's values, taken into a node. A field you changed since the last write or read stays as you have it (it
 * is pending); the others take the tracker's. `first`: what to do with a node never compared before: 'tracker' takes
 * the tracker's values (a sync you asked for), 'keep' leaves the node alone and only notes what the tracker has, so
 * the differences show as pending.
 */
export function takeTracker(
  n: PlanNode,
  tracker: Synced,
  o: { first: 'tracker' | 'keep'; only?: Field[]; stateName?: string },
) {
  const was = n.synced,
    mine = snapOf(n)
  if (!was && o.first === 'keep') {
    // noted, and the fields this read is for (a state, who has it) are the tracker's from the start
    n.synced = tracker
    for (const f of o.only ?? []) put(n, f, tracker[f], o.stateName)
    return
  }
  const next: Synced = was ? { ...was } : { ...tracker }
  for (const f of o.only ?? FIELDS) {
    if (was && mine[f] !== was[f]) continue // changed here since: yours until it is written
    put(n, f, tracker[f], o.stateName)
    ;(next as Record<Field, string | number>)[f] = tracker[f]
  }
  n.synced = next
}

export type Patch = {
  title?: string
  description?: string
  priority?: number
  estimate?: number
  /** the plan's node it goes under; '' for none */ parent?: string
  assigneeId?: string
  /** a workflow state's type (backlog, started, completed…) */ state?: string
  /** cut to Later: to the tracker's backlog */ backlog?: true
}
export type Pending =
  | { kind: 'create'; id: string; title: string; what: string[] }
  | { kind: 'update'; id: string; title: string; what: string[]; patch: Patch }
  | { kind: 'link'; id: string; title: string; what: string[]; from: string; to: string }
  | { kind: 'tie'; id: string; title: string; what: string[]; first: string; then: string }
  /** one of the planner's own (op linear-write: a label, a view…), made by writeLinear from `toWrite` */
  | { kind: 'write'; id: string; title: string; what: string[] }

const PRIORITY = ['none', 'urgent', 'high', 'medium', 'low']
const isIssue = (n?: PlanNode) => !!n && (n.kind === 'ticket' || n.kind === 'epic')
/** On GitHub only what an issue there holds is written: its title and its body (the estimate is a line of it). */
const GITHUB: Field[] = ['title', 'description', 'estimate', 'state']

type Tied = Pick<Plan, 'id' | 'title' | 'nodes'> & { linearProject?: string }
/**
 * Everything the tracker does not have yet: items to make, items whose fields changed, dependencies between items, and
 * the plan's ties to other plans (in Linear, where both are projects). In the order Write makes them.
 */
export function pendingOf(
  p: Pick<Plan, 'id' | 'nodes' | 'links' | 'related' | 'ties' | 'tiesWritten' | 'unwritable' | 'toWrite'>,
  all: Tied[] = [],
): Pending[] {
  const by = new Map(p.nodes.map((n) => [n.id, n]))
  const github = p.nodes.some((n) => n.created?.node)
  const out: Pending[] = []
  for (const n of p.nodes) if (!n.created) out.push({ kind: 'create', id: n.id, title: n.title, what: ['new'] })
  for (const n of p.nodes) {
    if (!n.created || !n.synced || !isIssue(n)) continue
    const now = snapOf(n),
      was = n.synced
    const what: string[] = [],
      patch: Patch = {}
    const changed = (f: Field) => now[f] !== was[f] && (!github || GITHUB.includes(f))
    if (changed('title')) {
      what.push('title')
      patch.title = now.title
    }
    if (changed('description')) {
      what.push('description')
      patch.description = now.description
    }
    if (changed('estimate') && now.estimate) {
      what.push(`estimate ${was.estimate || '?'} → ${now.estimate}`)
      patch.estimate = now.estimate
    }
    if (changed('priority')) {
      what.push(`priority ${PRIORITY[was.priority] ?? '?'} → ${PRIORITY[now.priority] ?? '?'}`)
      patch.priority = now.priority
    }
    if (changed('assigneeId') && now.assigneeId) {
      what.push(`assigned to ${n.assignee ?? 'someone else'}`)
      patch.assigneeId = now.assigneeId
    }
    if (changed('parent')) {
      const up = by.get(now.parent)
      if (now.parent === LATER) {
        what.push('to Backlog (cut)')
        patch.backlog = true
      } else if (isIssue(up)) {
        what.push(`under ${up!.created?.identifier ?? up!.title}`)
        patch.parent = now.parent
      } else if (isIssue(by.get(was.parent))) {
        what.push('no parent')
        patch.parent = ''
      }
    }
    // a state set here (the planner moved it, or a cut put it in Backlog above)
    if (changed('state') && now.state && !patch.backlog) {
      what.push(`to ${n.state?.name ?? now.state}`)
      patch.state = now.state
    }
    if (what.length) out.push({ kind: 'update', id: n.id, title: n.title, what, patch })
  }
  const made = new Set([...(p.related ?? []), ...(p.unwritable ?? [])])
  for (const l of p.links) {
    const a = by.get(l.from),
      b = by.get(l.to)
    if (!isIssue(a) || !isIssue(b) || made.has(`${l.from}>${l.to}`)) continue
    out.push({
      kind: 'link',
      id: `${l.from}>${l.to}`,
      title: `${a!.title} before ${b!.title}`,
      what: ['dependency'],
      from: l.from,
      to: l.to,
    })
  }
  if (!github)
    for (const [i, o] of (p.toWrite ?? []).entries())
      if (o.op === 'linear-write') out.push({ kind: 'write', id: `w${i}`, title: o.why ?? o.mutation, what: ['new'] })
  // a tie that orders two plans, as a dependency between their projects in Linear
  if (!github)
    for (const t of p.ties ?? []) {
      const other = all.find((x) => x.id === t.to)
      if (!other || (t.kind !== 'needs' && t.kind !== 'feeds')) continue
      if (other.nodes.some((n) => n.created?.node)) continue // a plan on GitHub has no project to depend on
      const key = `${t.kind}>${t.to}`
      if ((p.tiesWritten ?? []).includes(key) || (p.unwritable ?? []).includes(key)) continue
      const [first, then] = t.kind === 'needs' ? [t.to, p.id] : [p.id, t.to]
      out.push({
        kind: 'tie',
        id: key,
        title: t.kind === 'needs' ? `depends on ${other.title}` : `feeds into ${other.title}`,
        what: ['project dependency'],
        first,
        then,
      })
    }
  return out
}
/** "3 new, 2 changed, 1 dependency": what a Write would send, for the button. */
export function pendingText(list: Pending[]): string {
  const n = (k: Pending['kind']) => list.filter((x) => x.kind === k).length
  const part = (c: number, one: string, many = `${one}s`) => (c ? `${c} ${c === 1 ? one : many}` : '')
  return [
    part(n('create'), 'new', 'new'),
    part(n('update'), 'changed', 'changed'),
    part(n('link'), 'dependency', 'dependencies'),
    part(n('tie'), 'plan tie'),
    part(n('write'), 'other change'),
  ]
    .filter(Boolean)
    .join(', ')
}
