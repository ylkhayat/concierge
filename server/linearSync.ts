// A ticket's status in Linear follows the work Concierge does on it: an agent started on it → In Progress; its pull
// request is open for review → In Review; every pull request of it merged → Done. Only tickets Concierge has run (a
// ticket you never started here is left alone), only forward (never back to an earlier status), and each step once: a
// status you set by hand afterwards stays as you set it. Every change is a Linear write, so the publish switch decides
// (linear.ts gql); config.exec.syncStatus = false turns it off altogether.
import { config } from './config.ts'
import { gql, hasKey, type Ticket } from './linear.ts'
import { save, state } from './store.ts'

export type Stage = 'progress' | 'review' | 'done'
type St = { id: string; name: string; type: string; position: number }
const RANK: Record<Stage, number> = { progress: 1, review: 2, done: 3 }
const isReview = (s: { name: string }) => /review/i.test(s.name)
/** How far along a Linear status is: 0 not started, 1 in progress, 2 in review, 3 finished. */
export const rankOf = (s: { name: string; type: string }) =>
  s.type === 'completed' || s.type === 'canceled' || s.type === 'duplicate'
    ? 3
    : s.type === 'started'
      ? isReview(s)
        ? 2
        : 1
      : 0

/** The team's status for a stage (none: the team has no such status, e.g. no "In Review"). */
export function pickState(states: St[], to: Stage): St | undefined {
  const by = (xs: St[]) => [...xs].sort((a, b) => a.position - b.position)[0]
  if (to === 'done') {
    const done = states.filter((s) => s.type === 'completed')
    return done.find((s) => /^done$/i.test(s.name)) ?? by(done)
  }
  const started = states.filter((s) => s.type === 'started')
  if (to === 'review') return by(started.filter(isReview))
  const work = started.filter((s) => !isReview(s))
  return work.find((s) => /progress/i.test(s.name)) ?? by(work)
}

type RunLike = { ids: string[]; state: string; startedAt?: string }
type PrLike = { merged?: boolean; closed?: boolean; draft?: boolean }
/** The stage a ticket's work has reached here (none: Concierge never ran it, or nothing says yet). */
export function stageOf(
  t: Pick<Ticket, 'id' | 'prs' | 'source' | 'closed' | 'handedTo' | 'gone'>,
  runs: RunLike[],
  prOf: (repo: string, n: number) => PrLike | undefined,
): Stage | undefined {
  if (t.source || t.gone || t.handedTo) return undefined // (only a Linear ticket has a Linear status)
  const mine = runs.filter((r) => r.ids.includes(t.id) && (r.startedAt || r.state === 'running' || r.state === 'done'))
  if (!mine.length) return undefined
  const linked = t.prs.map((p) => prOf(p.repo, p.number))
  if (linked.length && linked.every((p) => p?.merged)) return 'done'
  if (t.closed) return undefined
  if (linked.some((p) => p && !p.merged && !p.closed && !p.draft)) return 'review'
  return 'progress'
}

const ISSUE =
  'query($id: String!) { issue(id: $id) { id state { id name type } team { states { nodes { id name type position } } } } }'
const MOVE = 'mutation($id: String!, $s: String!) { issueUpdate(id: $id, input: { stateId: $s }) { success } }'
const tried = new Map<string, number>() // "<ticket>|<stage>" → when it last failed (the switch off, Linear down): again in 10 minutes

/** After the tickets were read: move what has moved here. Returns the tickets it changed in Linear. */
export async function syncStatuses(tickets: Ticket[], now = Date.now()): Promise<string[]> {
  if (!hasKey() || config.exec.syncStatus === false) return []
  const runs = Object.values(state.execs),
    changed: string[] = []
  const at = (t: Ticket) => stageOf(t, runs, (repo, n) => state.prs[`${repo}#${n}`])
  // the first time: where every ticket stands now is taken as known, and nothing is moved. Only what happens from here
  // on changes Linear (turning this on must not move a whole list of old tickets at once)
  if (!state.linearMoved) {
    state.linearMoved = Object.fromEntries(
      tickets.flatMap((t) => {
        const s = at(t)
        return s ? [[t.id, s]] : []
      }),
    )
    save()
    return []
  }
  const moved = state.linearMoved
  for (const t of tickets) {
    const stage = at(t)
    if (
      !stage ||
      RANK[stage] <= (RANK[moved[t.id] as Stage] ?? 0) ||
      now - (tried.get(`${t.id}|${stage}`) ?? 0) < 600_000
    )
      continue
    try {
      const r = await gql<{ issue: { id: string; state: St; team: { states: { nodes: St[] } } } }>(ISSUE, { id: t.id })
      const to = pickState(r.issue.team.states.nodes, stage)
      // already there or further (you, or Linear's own GitHub link, moved it): nothing to do, and never back
      if (to && rankOf(to) > rankOf(r.issue.state)) {
        await gql(MOVE, { id: r.issue.id, s: to.id })
        changed.push(t.id)
        console.log(`linear: ${t.id} → ${to.name}`)
      }
      moved[t.id] = stage
      save(`linearMoved/${t.id}`)
    } catch (e) {
      tried.set(`${t.id}|${stage}`, now)
      console.warn(`linear: ${t.id} not moved to ${stage} (${(e as Error).message.split('\n')[0]})`)
    }
  }
  return changed
}

let seen = ''
/** Whether anything assigned to you changed in Linear since the last look (one small query): the list is read again then. */
export async function linearChanged(): Promise<boolean> {
  if (!hasKey() || !config.exec.command) return false
  const r = await gql<{ viewer: { assignedIssues: { nodes: { updatedAt: string }[] } } }>(
    'query { viewer { assignedIssues(first: 1, orderBy: updatedAt) { nodes { updatedAt } } } }',
  )
  const at = r.viewer.assignedIssues.nodes[0]?.updatedAt ?? ''
  const was = seen
  seen = at
  return !!was && at !== was
}
