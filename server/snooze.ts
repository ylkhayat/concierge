// Snoozed: a pull request, a stack or a ticket out of the Inbox until it changes, or until a time. A record in the
// state (state.snoozed, replicated with the rest), so every device shows the same list. "Until it changes" keeps a
// fingerprint of its facts as they were: another fingerprint, and it is back. With a time it is back at that time.
// Pure: the facts and the clock come in (snooze.test.ts); the route is routes/inbox.ts.
import { createHash } from 'node:crypto'
import type { Pr } from './store.ts'

/** `until`: back at that time. `sig`: back when its facts read differently. One of the two. */
export type Snooze = { at: string; until?: string; sig?: string }
/** What a list is told of a snoozed item: until when; no time: until it changes. */
export type Snoozed = { until?: string }

/** A thing that can be put away: "pr:<id>", "stack:<repo>#<bottom>", "ticket:<id>", "stack:ticket:<key>". */
export const isKey = (key: string) => /^(pr|stack|ticket):\S+$/.test(key)

const hash = (x: unknown) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12)

type PrMarks = Pick<
  Pr,
  | 'id'
  | 'closed'
  | 'headSha'
  | 'base'
  | 'draft'
  | 'mergeable'
  | 'ci'
  | 'reviewDecision'
  | 'awaiting'
  | 'feedbackAt'
  | 'job'
>
/**
 * What these pull requests are now, as one fingerprint: the head, the checks, the review, the comments that wait, what
 * is held for Publish, and the last run. Not a title, a time read or GitHub's "not known yet" about a merge: none of
 * them is news. `held`: how many fixes and drafts each has.
 */
export const prSig = (prs: PrMarks[], held: (id: string) => { fixes: number; replies: number }) =>
  hash(
    [...prs]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((p) => {
        const h = held(p.id)
        return [
          p.id,
          !!p.closed,
          p.headSha,
          p.base,
          !!p.draft,
          p.mergeable === 'CONFLICTING',
          p.ci?.state ?? '',
          p.ci?.sig ?? '',
          p.reviewDecision ?? '',
          p.awaiting ?? 0,
          p.feedbackAt ?? '',
          p.job?.state ?? '',
          p.job?.endedAt ?? '',
          h.fixes,
          h.replies,
        ]
      }),
  )

type TicketMarks = {
  id: string
  stateType: string
  run?: { id?: string; state?: string; endedAt?: string }
  lastComment?: { at: string }
  prs: { repo: string; number: number; state?: string; ci?: string | null; openThreads?: number }[]
}
/** The same for tickets: where the tracker has them, their last run, the last comment, their pull requests. Undefined
 *  while one of those pull requests is not read yet (after a restart): that is no change. */
export const ticketSig = (tickets: TicketMarks[]): string | undefined =>
  tickets.some((t) => t.prs.some((p) => p.ci === undefined))
    ? undefined
    : hash(
        [...tickets]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((t) => [
            t.id,
            t.stateType,
            t.run?.id ?? '',
            t.run?.state ?? '',
            t.run?.endedAt ?? '',
            t.lastComment?.at ?? '',
            t.prs.map((p) => [p.repo, p.number, p.state ?? '', p.ci ?? '', p.openThreads ?? 0]),
          ]),
      )

/** Whether it is still away. `sig`: its fingerprint now; undefined while it is not known (not read yet): it stays away,
 *  or a restart, which knows no ticket for its first minute, would bring every one back. */
export const away = (s: Snooze | undefined, sig: () => string | undefined, now: number): boolean => {
  if (!s) return false
  if (s.until) return Date.parse(s.until) > now
  const is = sig()
  return is === undefined || is === s.sig
}

/** What a list says of it; nothing when it is back. */
export const snoozedView = (
  s: Snooze | undefined,
  sig: () => string | undefined,
  now = Date.now(),
): Snoozed | undefined => (away(s, sig, now) ? { ...(s!.until && { until: s!.until }) } : undefined)

const YEAR = 366 * 86_400_000
/** The record of a new one, or why it can't be: a time that is no time, past, or more than a year off. */
export function snoozeOf(until: string | undefined, sig: string | undefined, now: number): Snooze | { error: string } {
  const at = new Date(now).toISOString()
  if (until === undefined)
    return sig === undefined ? { error: 'It is still being read. Try again in a moment' } : { at, sig }
  const t = Date.parse(until)
  if (Number.isNaN(t)) return { error: 'until must be a time' }
  if (t <= now) return { error: 'That time has passed' }
  if (t > now + YEAR) return { error: 'until is more than a year away' }
  return { at, until: new Date(t).toISOString() }
}

const FORGET = 90 * 86_400_000 // one about a thing nobody has seen since: closed long ago
/** The records of what is back, dropped: the same object when nothing is. */
export function stillAway(
  all: Record<string, Snooze>,
  sigOf: (key: string) => string | undefined,
  now: number,
): Record<string, Snooze> {
  const keep = Object.entries(all).filter(
    ([k, s]) => away(s, () => sigOf(k), now) && (s.until || now - Date.parse(s.at) < FORGET || sigOf(k) !== undefined),
  )
  return keep.length === Object.keys(all).length ? all : Object.fromEntries(keep)
}

/** What was snoozed, without these, for the same reason. The same object when none of them was. */
export const wokenBy = (all: Record<string, Snooze> | undefined, keys: readonly string[]) =>
  all && keys.some((k) => k in all) ? Object.fromEntries(Object.entries(all).filter(([k]) => !keys.includes(k))) : all

/** What was set aside, without these: a run of it failed, or stopped responding, which nobody would see there. */
export const backIn = (aside: string[] | undefined, keys: readonly string[]): string[] | undefined =>
  aside?.some((k) => keys.includes(k)) ? aside.filter((k) => !keys.includes(k)) : aside
