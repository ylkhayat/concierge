// Starting ticket runs (POST /exec), with the one hold a plan puts on them: a ticket whose plan waits for another plan,
// or was replaced by one, is refused once with the reason (server/plans.ts planHold, code plan-waits). The same start
// pressed again goes through: no dialog, the reason is the question.
import { api } from './lib.ts'

const held = new Set<string>()
export function startRun<T = unknown>(body: { ids: string[] } & Record<string, unknown>): Promise<T> {
  const key = [...body.ids].sort().join()
  return api('/exec', held.has(key) ? { ...body, anyway: true } : body).then(
    (r: T) => {
      held.delete(key)
      return r
    },
    (e: Error & { code?: string }) => {
      if (e.code === 'plan-waits') held.add(key)
      throw e
    },
  )
}
