// The account and model that answer: Auto, or one picked by hand in Advanced (src/next/work/ModelPick.tsx). On a pull
// request, a ticket or a plan the pick is that work's: the server keeps it (GET and POST /pick, server/ownPick.ts), every
// run on it takes it, whatever started the run, and Auto puts it back to what Settings choose. Where there is no such
// work (the assistant, a plan not made yet) it is kept in memory and goes with the message: `body`, to spread in the
// request. Never saved as the app's own choice, and Auto always in Basic.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { PickView } from '../../../server/routes/models.ts'
import { useAct } from '../../act.ts'
import { useBasic } from '../../level.ts'
import { api } from '../../lib.ts'
import { remember, useApi } from '../../query.ts'
import { bodyOf, forgetAll, keep, keptFor, subscribe, workKeyOf, type ModelChoice } from './modelPick.ts'

export type ModelPickState = {
  /** what is picked: an account and its model; none is Auto */
  choice: ModelChoice
  setChoice: (c: ModelChoice) => void
  /** the field to add to the send request: `{ model }` to spread into it; undefined for Auto, for a pick the server
   *  keeps, and always in Basic */
  body: ReturnType<typeof bodyOf>
  /** Basic: the picker is not shown and Auto is always used */
  basic: boolean
  /** the server keeps it for this work; `covers`: all of what it is for */
  own?: { covers: string[]; error?: string }
}

const pathOf = (on: string) => `/pick?on=${encodeURIComponent(on)}`
const put = (on: string, model: ModelChoice) => api('/pick', { on, ...(model && { model }) }) as Promise<PickView>

export function useModelChoice(id: string): ModelPickState {
  const basic = useBasic(),
    on = workKeyOf(id),
    path = on && pathOf(on)
  const own = useApi<PickView>(path, { enabled: !basic, staleTime: 30_000 }).data
  const kept = useSyncExternalStore(
    subscribe,
    () => keptFor(id),
    () => undefined,
  )
  // Basic: every choice made in Advanced is Auto again (the picker is gone, so nothing says it is still in force)
  useEffect(() => {
    if (basic) forgetAll()
  }, [basic])
  // shown as picked at once; refused, it is what it was, and the chip says why
  const save = useAct(async (c: ModelChoice) => {
    if (!on || !path) return
    remember(path, { ...own, covers: own?.covers ?? [], model: c })
    try {
      remember(path, await put(on, c))
    } catch (e) {
      remember(path, own)
      throw e
    }
  })
  const { run } = save
  const setChoice = useCallback((c: ModelChoice) => (on ? void run(c) : keep(id, c)), [id, on, run])
  const choice = basic ? undefined : on ? own?.model : kept
  return {
    choice,
    setChoice,
    body: on ? undefined : bodyOf(choice, basic),
    basic,
    ...(on && { own: { covers: own?.covers ?? [], error: save.error } }),
  }
}

/** A pick made before its work existed (a plan being written) goes with it, before its first run starts. */
export async function carryPick(from: string, on: string) {
  const c = keptFor(from)
  if (!c) return
  keep(from, undefined)
  await put(on, c)
}
