// "Walk me through it" on a PR that already has its explanation: answered from the stored tour at once, no agent run.
// The reply is the tour's overview and its first step, with the action that opens the whole tour. A PR with no
// explanation of its current head (or with no tour in it) is not answered here: the discussion runs as it always did.
import { asksForTour } from './lanes.ts'
import type { Overlay } from './explain.ts'
import type { Action } from './discussions.ts'

export const TOUR_ACTION: Action = { kind: 'tour', label: 'Take the guided tour' }

/** The words of the instant reply, from a stored explanation of this head; none when it has no tour to read from. */
export function tourReplyOf(o: Overlay | undefined, headSha: string): string | undefined {
  if (!o || o.headSha !== headSha || !o.tour?.steps.length) return undefined
  const t = o.tour
  const first = t.steps[0]
  const gist = [o.business?.headline, t.overview?.what ?? o.business?.what].filter((x) => x?.trim()).join('. ')
  if (!gist.trim()) return undefined
  const start = `${first.title}${(first.what ?? first.narrative) ? `: ${first.what ?? first.narrative}` : ''}`
  const more = t.steps.length > 1 ? ` ${t.steps.length} steps in all.` : ''
  return `${gist.replace(/\.*$/, '.')}\n\nStart with ${start.replace(/\.*$/, '.')}${more}`
}

/**
 * The instant answer, when `text` asks for the tour of a single PR whose explanation is stored. `say` records it (the
 * discussion's own, so a busy one returns false and falls back). Returns whether it answered.
 */
export function answerFromTour(
  text: string,
  pr: { headSha: string } | undefined,
  overlay: Overlay | undefined,
  say: (reply: string, actions: Action[]) => boolean,
): boolean {
  if (!pr || !asksForTour(text)) return false
  const reply = tourReplyOf(overlay, pr.headSha)
  return reply ? say(reply, [TOUR_ACTION]) : false
}
