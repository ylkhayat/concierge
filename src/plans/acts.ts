// How a plan's writes go. Each is a useAct (src/act.ts): one at a time from the click to the server's answer, the new plan
// put in the cache from the answer, and the reason when it failed. Where what you do can come faster than the server
// answers (a drag, a stepper clicked three times) useQueued keeps every change instead of dropping the ones that came
// meanwhile: they wait and go together once the one on its way is answered.
import { useRef } from 'react'
import type { Plan } from '../../server/plans.ts'
import { useAct } from '../act.ts'
import { api } from '../lib.ts'
import { refresh, remember } from '../query.ts'

/**
 * A write to `/plans/<plan><tail>` that takes what you do while it is under way. `wrap` makes the body, `merge` joins what
 * waited (the ops of two moves go one after the other; two changes to the plan's fields are one object). A failure is
 * told to `onError` and the plan is read again, so the board shows what the server holds, not the change it refused.
 */
export function useQueued<T>(
  plan: string,
  tail: string,
  wrap: (v: T) => object,
  merge: (queued: T, next: T) => T,
  onError: (e: Error) => void,
  onDone?: (r: Plan) => void,
) {
  const waiting = useRef<{ v: T } | undefined>(undefined)
  const flying = useRef(false)
  const again = useRef<(v: T) => void>(undefined)
  const settle = () => {
    flying.current = false
    const w = waiting.current
    waiting.current = undefined
    if (w) again.current?.(w.v)
  }
  const act = useAct((v: T) => api(`/plans/${plan}${tail}`, wrap(v)) as Promise<Plan>, {
    apply: (r) => {
      remember(`/plans/${plan}`, r)
      onDone?.(r)
    },
    onDone: settle,
    onError: (e) => {
      refresh(`/plans/${plan}`)
      onError(e)
      settle()
    },
  })
  const send = (v: T) => {
    if (flying.current) {
      waiting.current = { v: waiting.current ? merge(waiting.current.v, v) : v }
      return
    }
    flying.current = true
    void act.run(v)
  }
  again.current = send
  return send
}
