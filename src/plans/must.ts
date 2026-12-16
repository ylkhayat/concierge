// Must-haves and nice-to-haves (a ticket's moscow): the planner marks only what the goal cannot ship without as must,
// the product manager reshapes it, and the forecast holds the dates to the must-haves. Pure.
import type { PlanNode } from '../../server/plans.ts'

/** The plan without its nice-to-haves: every ticket marked should, could or won't left out. */
export const mustOnly = (nodes: PlanNode[]) =>
  nodes.filter((n) => n.kind !== 'ticket' || !n.moscow || n.moscow === 'must')

const wk = (w: number) => `${Math.ceil(w)} week${Math.ceil(w) === 1 ? '' : 's'}`
/** What is left, in weeks: the must-haves first when some of the plan is only nice to have. */
export const workLeft = (all: number, must?: number) =>
  must === undefined
    ? `About ${wk(all)} of work left`
    : `About ${wk(must)} for the must-haves, ${wk(all)} with the rest`
