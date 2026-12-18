// Explanations written before they are asked for: a PR of yours, or one you were asked to review, that appeared or
// moved gets its explanation in the background, so the tour is there when you open it. It waits behind everything you
// asked for (a queued task with `ahead` runs last), costs what an explanation costs (counted in today's spend, each run
// capped by the explain budget), and stops the moment the day's budget is spent or half gone.
import type { Pr } from './store.ts'

export const AHEAD = { perPoll: 2, spendFraction: 0.5 }

export type AheadWorld = {
  on: boolean // the knob (config.explainAhead, none: off)
  overBudget: boolean
  spentToday: number
  dailyBudget: number | null
  hasRepo: (repo: string) => boolean // a local checkout is configured
  queued: number // explanations already waiting or running here
}

/** Which PRs to explain ahead of time now: the ones that are yours or asked of you, with no explanation of this head. */
export function aheadCandidates(prs: Pr[], w: AheadWorld): Pr[] {
  if (!w.on || w.overBudget) return []
  // half the day's budget is the most background work may use: the rest is for what you ask
  if (w.dailyBudget != null && w.spentToday >= w.dailyBudget * AHEAD.spendFraction) return []
  const room = AHEAD.perPoll - w.queued
  if (room <= 0) return []
  return prs
    .filter((p) => {
      if (p.closed || p.dismissed || !p.headSha) return false
      if (!p.mine && !p.requested) return false // never for a PR that is neither yours nor asked of you
      if (!w.hasRepo(p.repo) || p.explainAfterBase) return false
      const e = p.explain
      if (!e) return true
      if (e.state === 'queued' || e.state === 'running') return false
      if (e.headSha === p.headSha) return false // done, failed or cancelled for this head: not again without you asking
      return true
    })
    .sort((a, b) => Number(!!b.mine) - Number(!!a.mine)) // yours first
    .slice(0, room)
}
