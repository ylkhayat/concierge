// Publish for a pull request or its stack, wired to the server: what it would do (shared/publish.ts), the write, and the
// button's state (design/PublishButton.tsx). A page, a row, a stack's line and the phone all take it from here.
import type { PrView } from '../server/index.ts'
import { publishOf, type Publishing } from '../shared/publish.ts'
import { publishFor } from '../shared/publishFor.ts'
import { usePublishing, type Pub } from './design/PublishButton.tsx'
import { useHeld } from './held.ts'
import { enc } from './lib.ts'

/** What a Publish lands, by name: a stack lands together, so its pull requests and its page share one. */
const keyOf = (p: PrView | undefined) =>
  !p ? '' : (p.stack?.length ?? 0) > 1 ? `stack:${p.repo}#${p.stack![0].number}` : `pr:${p.id}`

/** (with no machine for its repository nothing can be pushed: said on the button, as on every other one) */
const heldBack = (v: Publishing | undefined, why: string | undefined) =>
  v && why && !v.running ? { ...v, off: v.off ?? why } : v

/** A pull request's own Publish. In a stack it lands the stack, as its sentence says. */
export function usePublishPr(p: PrView | undefined, prs: PrView[], asked = false): Pub {
  const why = useHeld()[p?.repo ?? ''],
    view = p && publishFor(p, prs, asked)
  return usePublishing(
    heldBack(view, why),
    `/prs/${enc(p?.id ?? '')}/publish`,
    {},
    keyOf(p),
    view ?? (p?.mine && !p.closed ? publishOf(p, prs) : undefined),
  )
}

/** A stack's Publish, from any of its pull requests. */
export function usePublishStack(members: PrView[]): Pub {
  const on = members.find((p) => p.mine && !p.closed),
    why = useHeld()[on?.repo ?? '']
  return usePublishing(
    heldBack(on && publishOf(on, members), why),
    '/stacks/publish',
    { pr: on?.id },
    keyOf(on ?? members[0]),
  )
}
