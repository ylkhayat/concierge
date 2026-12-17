// The model a message is sent on: Auto, or one picked by hand in Advanced (src/next/work/ModelPick.tsx). One choice per
// work item (a PR's id, a ticket's), kept in memory for the session so it is still there when you move between items;
// never saved to the config (a remembered default would be a setting in Settings, and this is not one), and every
// choice goes back to Auto when the level goes back to Basic.
//
// How the composer mounts it (the composer is another branch's; nothing here edits it):
//
//   const model = useModelChoice(item.id)                 // item.id: the PR's id ("owner/repo#12") or the ticket's
//   <ModelPick model={model} work="revise" repo={pr.repo} />   // in the box's control row; renders nothing in Basic
//   api(`/prs/${id}/reply`, { text, board, ...model.body })    // body: { model: { account, model } }, or undefined for Auto
//
// `body` goes in the request of /prs/:id/reply, /exec/:run/reply and /exec/tickets/:id/steer. The answer then carries
// `model: { used, account, model, why? }`: `used: false` says the words were told to a run already working (or held
// for a queued one) and kept that run's model. A refused choice is a 422 { error, code } and nothing started.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useBasic } from '../../level.ts'
import { bodyOf, forgetAll, keep, keptFor, subscribe, type ModelChoice } from './modelPick.ts'

export type ModelPickState = {
  /** what is picked: an account and its model; none is Auto */
  choice: ModelChoice
  setChoice: (c: ModelChoice) => void
  /** the field to add to the send request: `{ model }` to spread into it; undefined for Auto, and always in Basic */
  body: ReturnType<typeof bodyOf>
  /** Basic: the picker is not shown and Auto is always used */
  basic: boolean
}

export function useModelChoice(id: string): ModelPickState {
  const basic = useBasic()
  const kept = useSyncExternalStore(
    subscribe,
    () => keptFor(id),
    () => undefined,
  )
  // Basic: every choice made in Advanced is Auto again (the picker is gone, so nothing says it is still in force)
  useEffect(() => {
    if (basic) forgetAll()
  }, [basic])
  const setChoice = useCallback((c: ModelChoice) => keep(id, c), [id])
  const choice = basic ? undefined : kept
  return { choice, setChoice, body: bodyOf(choice, basic), basic }
}
