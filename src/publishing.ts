// Publish for a pull request or its stack, wired to the server: what it would do (shared/publish.ts), the write, and the
// button's state (design/PublishButton.tsx). A page, a row and the phone all take it from here.
import type { PrView } from '../server/index.ts'
import { publishOf } from '../shared/publish.ts'
import { publishFor } from '../shared/publishFor.ts'
import { usePublishing, type Pub } from './design/PublishButton.tsx'
import { enc } from './lib.ts'

/** A pull request's own Publish. In a stack it lands the stack, as its sentence says. */
export const usePublishPr = (p: PrView, prs: PrView[], asked = false): Pub =>
  usePublishing(publishFor(p, prs, asked), `/prs/${enc(p.id)}/publish`, {})

/** A stack's Publish, from any of its pull requests. */
export const usePublishStack = (members: PrView[]): Pub => {
  const on = members.find((p) => p.mine && !p.closed)
  return usePublishing(
    on && publishOf(on, members),
    '/stacks/publish',
    { pr: on?.id },
    members[0] ? `stack:${members[0].id}` : '',
  )
}
