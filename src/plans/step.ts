// The plan's next step, the one button in its head: what waits on you first, then the draft into the plan, then the plan
// into its tracker. It goes back as soon as something new comes in (a question, a challenge's changes, a draft), so
// nothing unfinished is sent by mistake. What is further on stays in the head's menu.
import type { Plan } from '../../server/plans.ts'

type Facts = Pick<Plan, 'asks' | 'challenge' | 'scenario' | 'busy'>
export type Step = 'answer' | 'findings' | 'apply' | 'send'

/** The changes of its challenge the planner has not been given yet (0: none, or a "rethink" that waits for your way). */
export function changesOut({ challenge: c }: Pick<Plan, 'challenge'>): number {
  const k = c?.conclusion
  if (!k || c.told || (k.verdict === 'rethink' && !c.settled)) return 0
  return k.changes.length
}

export function stepOf(p: Facts): Step {
  // (while it works its questions are taken and its findings are with it: the button stays on the draft, and waits)
  if (!p.busy && p.asks?.length) return 'answer'
  if (!p.busy && changesOut(p)) return 'findings'
  return p.scenario?.ops.length ? 'apply' : 'send'
}
