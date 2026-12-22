// Analyse's steps as the page lists them (Plan.tsx).
import type { PlanStep } from '../../../server/skillPlan.ts'
import type { AxisId } from '../../../server/skillScore.ts'

export type StepGroup = { id: string; axis?: AxisId; steps: PlanStep[]; alone?: boolean }
/**
 * More than six steps: one group per axis they raise, in the plan's own order (the first group holds its best step), the
 * ones that raise none last. Concierge's own cost, and a short plan, stay lines of their own.
 */
export function groupSteps(steps: PlanStep[]): StepGroup[] {
  const alone = (s: PlanStep): StepGroup => ({ id: s.id, steps: [s], alone: true })
  if (steps.length <= 6) return steps.map(alone)
  const own = steps.filter((s) => s.kind === 'pointer')
  const by = new Map<string, StepGroup>()
  for (const s of steps.filter((s) => s.kind !== 'pointer' && s.axis))
    by.set(s.axis!, { id: s.axis!, axis: s.axis, steps: [...(by.get(s.axis!)?.steps ?? []), s] })
  const none = steps.filter((s) => s.kind !== 'pointer' && !s.axis)
  return [...own.map(alone), ...by.values(), ...(none.length ? [{ id: 'other', steps: none }] : [])]
}
