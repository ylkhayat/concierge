// While you were away: when you were last in front of an open page, on whichever of your devices, and what ended since.
// A page in front of you says so once a minute (src/here.ts); half an hour without a word from any of them is away. What
// happened then is counted from the records themselves, the runs and the pull requests. One time is kept, and the last
// time away until its line is closed.
import type { RunRecord } from './runRecord.ts'
import { save, state } from './store.ts'

export const AWAY_MS = 30 * 60_000
/** From when to when; no `to`: you are away now. */
export type Away = { from: string; to?: string }
export type Here = { at: string; away?: Away }

/** You are in front of a page now. Back after half an hour or more, what happened meanwhile is kept to be told. */
export function hereNow(now = Date.now()) {
  const at = new Date(now).toISOString(),
    away = awayAt(now)
  state.here = { at, ...(away && { away: { to: at, ...away } }) }
  save('here')
}
/** The time away its line speaks of: the one you are on, or the last one, until it is closed. */
export function awayAt(now = Date.now()): Away | undefined {
  const h = state.here
  return h && now - Date.parse(h.at) >= AWAY_MS ? { from: h.at } : h?.away
}
/** Its line was read: it is not shown again, on any device. */
export function awayRead() {
  if (!state.here?.away) return
  delete state.here.away
  save('here')
}

type At = { repo?: string }
/** What ended while you were away, each with its repository. */
export type Meanwhile = Record<'finished' | 'failed' | 'merged' | 'approved', readonly At[]>
type PrAt = At & { mine?: boolean; merged?: boolean; closedAt?: string; approvedAt?: string }
/** A run for no work in particular counts when it failed, which nothing else shows; one that was approved and merged is
 *  one merged. */
export function meanwhile(
  away: Away,
  runs: readonly Pick<RunRecord, 'endedAt' | 'ended' | 'work' | 'repo'>[],
  prs: readonly PrAt[],
): Meanwhile {
  const then = (at?: string) => !!at && at >= away.from && (!away.to || at <= away.to)
  const ended = runs.filter((r) => then(r.endedAt)),
    yours = prs.filter((p) => p.mine)
  const merged = yours.filter((p) => p.merged && then(p.closedAt))
  return {
    finished: ended.filter((r) => r.ended === 'done' && r.work),
    failed: ended.filter((r) => r.ended === 'failed'),
    merged,
    approved: yours.filter((p) => then(p.approvedAt) && !merged.includes(p)),
  }
}
/** The same from the state, as it is now. */
export function meanwhileNow(now = Date.now()): Meanwhile | undefined {
  const away = awayAt(now)
  return away && meanwhile(away, Object.values(state.runs ?? {}), Object.values(state.prs))
}
