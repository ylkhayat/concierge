// How plans move together (planTies.ts says how they are tied; this says what follows from it). From the tracker's own
// data where there is any: a plan's standing is its tickets' states in Linear or on GitHub, and a ticket of one plan
// that blocks a ticket of another is a dependency between the two plans, whether anyone tied them or not. From that:
// which plans a plan waits for, which one replaced it, which it opens once done, and the order they go in.
// Pure: no state of its own (plans.ts keeps the tracker's data fresh and acts on what this says).
import type { Plan, PlanNode } from './planOps.ts'
import type { Tie, TieKind } from './planTies.ts'

export type Tracker = 'linear' | 'github'
/** How far a plan is, counted on the tickets it has in its tracker (a draft has none). */
export type Standing = {
  total: number
  done: number
  started: number
  state: 'draft' | 'todo' | 'doing' | 'done'
  from?: Tracker
}
type Flowing = Pick<Plan, 'id' | 'title' | 'nodes'> & {
  ties?: Tie[]
  outside?: string[]
  linearProject?: string
  projectBefore?: string[]
}

const trackerOf = (n: PlanNode): Tracker => (n.created?.node ? 'github' : 'linear')
/** The id its tracker knows a made node by (GitHub: the issue's node id). */
const trackerId = (n: PlanNode) => n.created?.node ?? n.created?.id

export function standingOf(p: Pick<Plan, 'nodes'>): Standing {
  const parents = new Set(p.nodes.filter((n) => n.created).map((n) => n.parent))
  // the work itself: made tickets, and made epics nothing made sits under; cancelled ones are no longer part of it
  const work = p.nodes.filter(
    (n) =>
      n.created && (n.kind === 'ticket' || (n.kind === 'epic' && !parents.has(n.id))) && n.state?.type !== 'canceled',
  )
  const done = work.filter((n) => n.state?.type === 'completed').length
  const started = work.filter((n) => n.state?.type === 'started').length
  const state = !work.length ? 'draft' : done === work.length ? 'done' : done || started ? 'doing' : 'todo'
  return { total: work.length, done, started, state, ...(work[0] && { from: trackerOf(work[0]) }) }
}
/** "3 of 8 done in Linear", "not in a tracker yet". */
export const standingText = (s: Standing) =>
  s.state === 'draft'
    ? 'not in a tracker yet'
    : `${s.done} of ${s.total} done${s.from ? ` ${s.from === 'github' ? 'on GitHub' : 'in Linear'}` : ''}`

export type SeenTie = Tie & { from: Tracker; why: string }
/**
 * The dependencies the tracker itself holds between this plan and others: a ticket of another plan blocks one of this
 * plan's. `outside` (kept at each sync, plans.ts) lists a plan's blocks that reach out of it: "node>trackerId" (its node
 * blocks that issue) and "trackerId>node" (that issue blocks its node).
 */
export function seenTies(p: Flowing, all: Flowing[]): SeenTie[] {
  const owner = new Map<string, { plan: Flowing; node: PlanNode }>()
  for (const plan of all)
    for (const node of plan.nodes) if (trackerId(node)) owner.set(trackerId(node)!, { plan, node })
  const name = (n: PlanNode) => n.created?.identifier ?? n.id
  const why = new Map<string, { from: Tracker; pairs: string[] }>()
  const note = (blocker: { plan: Flowing; node: PlanNode }, mine: PlanNode) => {
    if (blocker.plan.id === p.id) return
    const w = why.get(blocker.plan.id) ?? { from: trackerOf(mine), pairs: [] }
    const pair = `${name(blocker.node)} blocks ${name(mine)}`
    if (!w.pairs.includes(pair)) w.pairs.push(pair)
    why.set(blocker.plan.id, w)
  }
  const node = (plan: Flowing, id: string) => plan.nodes.find((n) => n.id === id)
  // said on this plan: an outside issue blocks one of its nodes
  for (const o of p.outside ?? []) {
    const [a, b] = o.split('>')
    const mine = node(p, b),
      theirs = owner.get(a)
    if (mine && theirs) note(theirs, mine)
  }
  // said on another plan: one of its nodes blocks an issue that is this plan's
  for (const x of all) {
    if (x.id === p.id) continue
    for (const o of x.outside ?? []) {
      const [a, b] = o.split('>')
      const theirs = node(x, a),
        mine = owner.get(b)
      if (theirs && mine?.plan.id === p.id) note({ plan: x, node: theirs }, mine.node)
    }
  }
  // and between their projects: a dependency Linear holds from another plan's project to this plan's
  for (const id of p.projectBefore ?? []) {
    const x = all.find((y) => y.id !== p.id && y.linearProject === id)
    if (!x) continue
    const w = why.get(x.id) ?? { from: 'linear' as Tracker, pairs: [] }
    w.pairs.unshift('a dependency between their projects')
    why.set(x.id, w)
  }
  return [...why].map(([to, w]) => ({
    to,
    kind: 'needs' as TieKind,
    from: w.from,
    why: w.pairs.slice(0, 3).join(', ') + (w.pairs.length > 3 ? ` and ${w.pairs.length - 3} more` : ''),
  }))
}
/**
 * The projects that come before one, from Linear's project dependencies as it gives them: `relations` (this project is
 * the source) and `inverseRelations` (it is the related one). Linear does not name a blocker: a dependency joins two
 * anchors (a project's start or end), and the source comes first unless it is the source's start that hangs on the
 * other's end.
 */
export function projectsBefore(
  relations: { anchorType: string; relatedAnchorType: string; relatedProject?: { id: string } }[],
  inverse: { anchorType: string; relatedAnchorType: string; project?: { id: string } }[],
): string[] {
  const sourceLater = (r: { anchorType: string; relatedAnchorType: string }) =>
    r.anchorType === 'start' && r.relatedAnchorType === 'end'
  return [
    ...new Set([
      ...relations.filter(sourceLater).map((r) => r.relatedProject?.id),
      ...inverse.filter((r) => !sourceLater(r)).map((r) => r.project?.id),
    ]),
  ].filter((x): x is string => !!x)
}
/** Every tie that counts for a plan: the ones said on it, and the ones its tracker holds (not said twice). */
export function tiesOf(p: Flowing, all: Flowing[]): (Tie & { from?: Tracker; why?: string })[] {
  const own = (p.ties ?? []).filter((t) => all.some((x) => x.id === t.to))
  const seen = seenTies(p, all)
  return [
    // a tie you said that the tracker also holds carries its evidence
    ...own.map((t) => {
      const s = t.kind === 'needs' ? seen.find((x) => x.to === t.to) : undefined
      return s ? { ...t, from: s.from, why: s.why } : t
    }),
    ...seen.filter((s) => !own.some((t) => t.to === s.to)),
  ]
}

/** For every plan, the plans that come before it: the ones it needs, and the ones that feed it. */
export function beforeOf(all: Flowing[]): Map<string, Set<string>> {
  const before = new Map<string, Set<string>>(all.map((p) => [p.id, new Set<string>()]))
  for (const p of all)
    for (const t of tiesOf(p, all)) {
      if (t.kind === 'needs') before.get(p.id)?.add(t.to)
      if (t.kind === 'feeds') before.get(t.to)?.add(p.id)
    }
  return before
}
/** The plan that replaced this one, if any (the newest say wins; a chain is followed to its end). */
export function replacementOf(id: string, all: Flowing[]): Flowing | undefined {
  let at = id,
    found: Flowing | undefined
  for (let i = 0; i < 8; i++) {
    const next = all.find(
      (x) => x.id !== at && x.id !== id && (x.ties ?? []).some((t) => t.kind === 'supersedes' && t.to === at),
    )
    if (!next) break
    found = next
    at = next.id
  }
  return found
}
/**
 * Would these ties, said on this plan, close a loop of "comes before" (A needs B, B needs A)? Then nothing could ever
 * start: the title of the plan the loop goes through, else nothing.
 */
export function loopWith(id: string, ties: Tie[], all: Flowing[]): string | undefined {
  const next = all.map((p) => (p.id === id ? { ...p, ties } : p))
  const before = beforeOf(next)
  const seen = new Set<string>()
  const reach = (from: string): boolean => {
    for (const b of before.get(from) ?? []) {
      if (b === id) return true
      if (seen.has(b)) continue
      seen.add(b)
      if (reach(b)) return true
    }
    return false
  }
  if (!reach(id)) return undefined
  const through = [...(before.get(id) ?? [])].find(
    (b) => b === id || seen.has(b) || (before.get(b) ?? new Set()).has(id),
  )
  return next.find((p) => p.id === through)?.title ?? 'another plan'
}

export type Near = { id: string; title: string; standing: Standing }
export type Flow = {
  standing: Standing
  /** the plans it comes after that are not done yet (a replaced one counts as its replacement) */ waits: Near[]
  /** the plans that come after it */ opens: Near[]
  /** the plan that replaced it */ replacedBy?: { id: string; title: string }
  /** its place in the order: 0 goes first */ step: number
  /** in one word, what it can do now */ now: 'replaced' | 'done' | 'waiting' | 'ready' | 'draft'
}
export function flowOf(p: Flowing, all: Flowing[]): Flow {
  const before = beforeOf(all)
  const by = new Map(all.map((x) => [x.id, x]))
  const near = (x: Flowing): Near => ({ id: x.id, title: x.title, standing: standingOf(x) })
  const standing = standingOf(p)
  const waits = [...(before.get(p.id) ?? [])]
    .map((id) => replacementOf(id, all) ?? by.get(id))
    .filter((x): x is Flowing => !!x && x.id !== p.id)
    .filter((x, i, l) => l.findIndex((y) => y.id === x.id) === i)
    .map(near)
    .filter((n) => n.standing.state !== 'done')
  const opens = all.filter((x) => x.id !== p.id && before.get(x.id)?.has(p.id)).map(near)
  const r = replacementOf(p.id, all)
  const step = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    return Math.max(-1, ...[...(before.get(id) ?? [])].map((b) => step(b, seen))) + 1
  }
  const now = r
    ? 'replaced'
    : standing.state === 'done'
      ? 'done'
      : waits.length
        ? 'waiting'
        : standing.state === 'draft'
          ? 'draft'
          : 'ready'
  return {
    standing,
    waits,
    opens,
    ...(r && { replacedBy: { id: r.id, title: r.title } }),
    step: step(p.id, new Set()),
    now,
  }
}

/** What the planner, and an agent on one of the plan's tickets, is told about where the plan stands among the others. */
export function flowText(p: Flowing, all: Flowing[]): string {
  const f = flowOf(p, all)
  const lines: string[] = []
  if (f.replacedBy)
    lines.push(`This plan was superseded by "${f.replacedBy.title}": its work is not to be done as planned here.`)
  for (const w of f.waits)
    lines.push(`It waits for "${w.title}" (${standingText(w.standing)}): work that needs its outcome cannot start yet.`)
  for (const o of f.opens) lines.push(`"${o.title}" waits for this plan (this plan: ${standingText(f.standing)}).`)
  const seen = seenTies(p, all)
  for (const s of seen) {
    const other = all.find((x) => x.id === s.to)
    if (other)
      lines.push(`${s.from === 'github' ? 'GitHub' : 'Linear'} holds a dependency on "${other.title}": ${s.why}.`)
  }
  return lines.length
    ? `Where this plan stands among the others (from the trackers):\n${lines.map((l) => `- ${l}`).join('\n')}`
    : ''
}

/**
 * What changed since the plans a plan waited for were last noted: the ones that are done now. `waited` is the list
 * kept on the plan; returns the new list to keep and the titles to announce.
 */
export function unblocked(waited: string[] | undefined, f: Flow, all: Flowing[]): { keep: string[]; freed: string[] } {
  const keep = f.waits.map((w) => w.id)
  const freed = (waited ?? [])
    .filter((id) => !keep.includes(id))
    .map((id) => all.find((x) => x.id === id))
    .filter((x): x is Flowing => !!x && standingOf(x).state === 'done')
    .map((x) => x.title)
  return { keep, freed }
}
