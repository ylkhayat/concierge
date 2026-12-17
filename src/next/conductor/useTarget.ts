// Whether Conductor is the dock's target on this page, whether its card is open, and which conductor it shows: kept per
// target in the dock's store (a page keeps its choice, another page has its own), so the one box never shows one page's
// state on another. `make` drafts a plan from a goal and opens the card on it.
import { useCallback, useRef } from 'react'
import { dock, useSlice } from '../dock/store.ts'
import type { Submit } from '../dock/hooks.ts'
import { conductor } from './data.ts'
import type { Known } from './model.ts'
import { conductorSubmit } from './target.ts'

export type ConductorTarget = {
  on: boolean
  open: boolean // the card shows (the target is on and the card was not closed)
  cid?: string
  set: (on: boolean) => void
  close: () => void
  pick: (id: string) => void
  submit: (text: string, known: Known) => Submit | undefined
}

export function useConductorTarget(key: string): ConductorTarget {
  const [to, setTo] = useSlice<string>(key, 'to')
  const [shut, setShut] = useSlice<boolean>(key, 'shut')
  const [cid, setCid] = useSlice<string>(key, 'cid')
  const on = to === 'conductor'
  const live = useRef({ on })
  live.current = { on }
  const set = useCallback(
    (v: boolean) => {
      setTo(v ? 'conductor' : undefined)
      setShut(false)
    },
    [setTo, setShut],
  )
  const make = (goal: string, targets: Parameters<typeof conductor.draft>[1]) => {
    // (the target comes on with the draft: a slash command from any page opens the card on it)
    setTo('conductor')
    setShut(false)
    conductor.draft(goal, targets).then(
      (v) => setCid(v.id),
      (e: Error) => dock.say(e.message, undefined, 'hint'),
    )
  }
  return {
    on,
    open: on && !shut,
    cid,
    set,
    close: () => setShut(true),
    pick: (id) => setCid(id),
    submit: (text, known) =>
      conductorSubmit(text, { on: live.current.on, known }, make, (m) => dock.say(m, undefined, 'hint')),
  }
}
