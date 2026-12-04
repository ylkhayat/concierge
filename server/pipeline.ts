// The pipeline: what may happen next in a stack, decided in one place from each PR's state. Pure (the page imports it
// too), so the server and the page can never disagree, and every rule has a test (pipeline.test.ts).
//
// Two kinds of step, nothing else:
//   a PR's own step   revise, a fix round, a yes to its push. It adds commits to its own branch with a plain push
//                     (side.ts stackNote), so it never waits on the PRs below: any number run side by side
//   the stack's land  one rebase for the whole stack, at its tip: from the bottom up to the highest PR that is ready or
//                     has fixes waiting, with every PR up to there idle and settled. One atomic push (actions.ts
//                     rebaseChain); a PR above the tip keeps working, its fixes land with a later one
// Locks are what runs now: an agent on the PR, or a tool run (a land holds every PR it covers). The sync rebuilds the
// stack each time, so a PR merged below, one added or a new order just reads differently on the next tick.
import type { DriveStep } from './side.ts'

export type Member = {
  id: string; number: number; mine: boolean
  driven: boolean // Drive takes it on to ready by itself
  lock?: string // what holds it now: 'agent', or a tool run's action ('smart-rebase' is a land)
  step: DriveStep // its own next step (side.ts driveStepOf)
  side: boolean // fixes waiting on an old side branch (concierge/fix/<head>, from before agents pushed their own branch)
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
  auto: boolean // the land may go by itself ("publish when ready" ticked, every driven PR settled, no failed land)
  counts: Record<Exclude<Lane, 'landing'>, number> // over the driven PRs (all of yours when none is driven)
  goal: number // the driven PRs still with a way to go: working, up next, yours, ready
  alignable: boolean // the old align may move it: nobody drives it, no side branch waits, nothing runs
  sides: string[] // PRs with fixes waiting on their side branch
  stop?: { id: string; lane: Lane } // where the land's reach ends, and why: the first PR from the bottom that is working, landing or not settled
}

const laneOf = (m: Member): Lane =>
  m.lock === 'smart-rebase' ? 'landing' : m.lock || m.step === 'busy' ? 'busy'
    : m.step === 'revise' || m.step === 'fix' || m.step === 'push' ? 'todo' : m.step

export function planStack(ms: Member[], o: { auto?: boolean } = {}): Plan {
  const lanes = Object.fromEntries(ms.map((m) => [m.id, laneOf(m)])) as Record<string, Lane>
  const driven = ms.filter((m) => m.driven)
  const counted = driven.length ? driven : ms.filter((m) => m.mine)
  const counts = { busy: 0, todo: 0, yours: 0, ready: 0, done: 0 }
  for (const m of counted) { const l = lanes[m.id]; counts[l === 'landing' ? 'busy' : l]++ }
  const start = driven.filter((m) => !m.lock && (m.step === 'revise' || m.step === 'fix' || m.step === 'push')).map((m) => ({ id: m.id, step: m.step as 'revise' | 'fix' | 'push' }))
  // the land: from the bottom while each is idle and settled; its tip the highest of those with something to carry
  const reach: Member[] = []
  for (const m of ms) { if (m.lock || (m.step !== 'ready' && m.step !== 'done')) break; reach.push(m) }
  const carries = (m: Member) => m.step === 'ready' || m.side || !!m.behind
  const tip = reach.findLastIndex(carries)
  const land = tip < 0 ? undefined : { ids: reach.slice(0, tip + 1).map((m) => m.id), post: reach.slice(0, tip + 1).filter((m) => m.step === 'ready').map((m) => m.id), fixes: reach.slice(0, tip + 1).filter(carries).length }
  const landing = ms.filter((m) => m.lock === 'smart-rebase').map((m) => m.id)
  const auto = !!o.auto && !!land && !landing.length && driven.length > 0 && driven.every((m) => !m.lock && (m.step === 'ready' || m.step === 'done')) && !ms.some((m) => m.landFailed)
  return { lanes, start, land, landing, auto, counts, goal: counts.busy + counts.todo + counts.yours + counts.ready,
    alignable: !driven.length && !ms.some((m) => m.side || m.lock),
    sides: ms.filter((m) => m.side).map((m) => m.id), ...(reach.length < ms.length && { stop: { id: ms[reach.length].id, lane: lanes[ms[reach.length].id] } }) }
}
