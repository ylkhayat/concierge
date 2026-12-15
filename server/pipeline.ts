// The pipeline: what may happen next in a stack, decided in one place from each PR's state. Pure (the page imports it
// too), so the server and the page can never disagree, and every rule has a test (pipeline.test.ts).
//
// Two kinds of step, nothing else:
//   a PR's own step   revise, a fix round, a yes to its push. It adds commits to its own branch with a plain push
//                     (side.ts stackNote), so it never waits on the PRs below: any number run side by side
//   the stack's land  from the bottom through every idle, settled PR, when one of them is ready or has fixes waiting. One atomic push (actions.ts
//                     landStack); a PR above the tip keeps working, its fixes land with a later one
// Locks are what runs now: an agent on the PR, or a tool run (a land holds every PR it covers). The sync rebuilds the
// stack each time, so a PR merged below, one added or a new order just reads differently on the next tick.
import type { DriveStep } from './side.ts'

export type Member = {
  id: string
  number: number
  mine: boolean
  driven: boolean // Drive takes it on to ready by itself
  lock?: string // what holds it now: 'agent', or a tool run's action ('publish' is a land)
  step: DriveStep // its own next step (side.ts driveStepOf)
  fixes: boolean // fixes in the ledger waiting for Publish (fixes.ts)
  behind?: boolean // its base moved past it (the PR below was pushed to): the land restacks it
  landFailed?: boolean // the last land over it failed: nothing retries it by itself
}
// what the page shows per PR: working, up next (Drive starts it), waits on you, ready (replies drafted), finished, landing
export type Lane = 'busy' | 'todo' | 'yours' | 'ready' | 'done' | 'landing'
export type Plan = {
  lanes: Record<string, Lane>
  start: { id: string; step: 'revise' | 'fix' | 'push' }[] // PR steps to start now (driven, idle)
  land?: { ids: string[]; post: string[]; fixes: number } // the stack step: PRs it covers (bottom..tip), replies to post after it, how many carry something
  landing: string[] // PRs under a land now
  counts: Record<Exclude<Lane, 'landing'>, number> // over the driven PRs (all of yours when none is driven)
  goal: number // the driven PRs still with a way to go: working, up next, yours, ready
  alignable: boolean // the old align may move it: nobody drives it, no fix waits, nothing runs
  sides: string[] // PRs with fixes waiting for Publish
  stop?: { id: string; lane: Lane } // where the land's reach ends, and why: the first PR from the bottom that is working, landing or not settled
}

const isLand = (lock?: string) => lock === 'publish' || lock === 'smart-rebase'
const laneOf = (m: Member): Lane =>
  isLand(m.lock)
    ? 'landing'
    : m.lock || m.step === 'busy'
      ? 'busy'
      : m.step === 'revise' || m.step === 'fix' || m.step === 'push'
        ? 'todo'
        : m.step

export function planStack(ms: Member[]): Plan {
  const lanes = Object.fromEntries(ms.map((m) => [m.id, laneOf(m)])) as Record<string, Lane>
  const driven = ms.filter((m) => m.driven)
  const counted = driven.length ? driven : ms.filter((m) => m.mine)
  const counts = { busy: 0, todo: 0, yours: 0, ready: 0, done: 0 }
  for (const m of counted) {
    const l = lanes[m.id]
    counts[l === 'landing' ? 'busy' : l]++
  }
  const start = driven
    .filter((m) => !m.lock && (m.step === 'revise' || m.step === 'fix' || m.step === 'push'))
    .map((m) => ({ id: m.id, step: m.step as 'revise' | 'fix' | 'push' }))
  // the land: from the bottom while each is idle and settled; its tip the highest of those with something to carry
  const carries = (m: Member) => m.step === 'ready' || m.fixes || !!m.behind
  // it starts at the lowest PR with something of its own to land, not at the bottom: a PR below that waits on you
  // isn't changing, and held every ready PR above it (#5844 ready, the stack offering nothing). The PRs below keep
  // their heads; one that lands later restacks this part again
  // One working below still holds it (its agent may yet change what this sits on); a PR only behind starts from the one below, to be restacked onto it
  const low = ms.findIndex((m) => m.lock || m.step === 'busy' || carries(m))
  const first =
    low < 0 || ms[low].lock || ms[low].step === 'busy'
      ? -1
      : ms[low].step === 'ready' || ms[low].fixes || low === 0
        ? low
        : low - 1
  const reach: Member[] = []
  // a PR that waits on you (a question, red CI) doesn't change while it waits: the land restacks it and goes on. Before,
  // one red PR low in a 22-PR stack held the ten ready above it (Smart publish · 1). One working, or about to, stops it
  for (const [i, m] of (first < 0 ? [] : ms.slice(first)).entries()) {
    if (m.lock || (i > 0 && m.step !== 'ready' && m.step !== 'done' && m.step !== 'yours')) break
    reach.push(m)
  }
  const tip = reach.findLastIndex(carries)
  // past the tip too: every settled PR above it is restacked in the same push, or it would sit on the old head below
  const land =
    tip < 0
      ? undefined
      : {
          ids: reach.map((m) => m.id),
          post: reach
            .slice(0, tip + 1)
            .filter((m) => m.step === 'ready')
            .map((m) => m.id),
          fixes: reach.slice(0, tip + 1).filter(carries).length,
        }
  const landing = ms.filter((m) => isLand(m.lock)).map((m) => m.id)
  return {
    lanes,
    start,
    land,
    landing,
    counts,
    goal: counts.busy + counts.todo + counts.yours + counts.ready,
    alignable: !driven.length && !ms.some((m) => m.fixes || m.lock),
    sides: ms.filter((m) => m.fixes).map((m) => m.id),
    ...(first >= 0 &&
      first + reach.length < ms.length && {
        stop: { id: ms[first + reach.length].id, lane: lanes[ms[first + reach.length].id] },
      }),
  }
}
