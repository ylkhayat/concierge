// Conductor as a place the dock's words can go: what a submit does while it is the target, and for `/conductor <goal>` and
// `/ship <ticket|pr>` on any page. Pure (target.test.ts): it gives the dock a `Submit` (hooks.ts) and the effect to run.
import type { Submit } from '../dock/hooks.ts'
import { goalOf, shipOf, type Known, type Targets } from './model.ts'

export const DRAFT_KEY = 'conductor:new' // the goal box's own draft while Conductor is the target (never the agent's)
export const PLACEHOLDER = 'Say what to get done: “ship AI-1659”, “review my queue”…'

export type Make = (goal: string, targets: Targets) => void
/** The words are for the conductor: the two slash commands anywhere, any other plain words while it is the target (a `/…` that
 *  is none of them was already tried as a move by the dock). Nothing here when they are not. */
export function conductorSubmit(
  text: string,
  o: { on: boolean; known: Known },
  make: Make,
  say: (m: string) => void,
): Submit | undefined {
  const t = text.trim()
  const m = /^\/(conductor|ship)(?:\s+([\s\S]*))?$/i.exec(t)
  const r = m
    ? m[1].toLowerCase() === 'ship'
      ? shipOf(m[2] ?? '', o.known)
      : goalOf(m[2] ?? '', o.known)
    : !o.on || t.startsWith('/')
      ? undefined
      : goalOf(t, o.known)
  if (!r) return undefined
  return 'error' in r
    ? { kind: 'consume', clear: false, run: () => say(r.error) }
    : { kind: 'consume', clear: true, run: () => make(r.goal, r.targets) }
}
