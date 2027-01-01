// The plan's next step, the one button in its head: what waits on you first, then the plan into its tracker. It goes back
// as soon as something new comes in (a question, a challenge's changes), so nothing unfinished is sent by mistake.
import type { Plan } from '../../server/plans.ts'

type Facts = Pick<Plan, 'asks' | 'challenge' | 'busy'>
export type Step = 'answer' | 'findings' | 'send'

/** The changes of its challenge the planner has not been given yet (0: none, or a "rethink" that waits for your way). */
export function changesOut({ challenge: c }: Pick<Plan, 'challenge'>): number {
  const k = c?.conclusion
  if (!k || c.told || (k.verdict === 'rethink' && !c.settled)) return 0
  return k.changes.length
}

export function stepOf(p: Facts): Step {
  // (while it works its questions are taken and its findings are with it: the button stays on sending, and waits)
  if (p.busy) return 'send'
  return p.asks?.length ? 'answer' : changesOut(p) ? 'findings' : 'send'
}
