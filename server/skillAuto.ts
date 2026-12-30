// Analyse on its own: after each health check, the costliest skills of the owner's own sources (what their runs cost a
// month, measured) are analysed, one at a time, each at most once a version, within a budget a month (config
// skillAutoBudgetUsd, $10 unless set). A skill whose change is out as a pull request, or that already has a plan
// waiting, is left alone. The plan it makes is the same as the page's Analyse: the owner approves it (Open PR) or not.
// Only the machine that runs Concierge's work does it (fleet.ts), so two machines never analyse the same skill.
import { budgetFor } from './skillCost.ts'
import { config } from './config.ts'
import { fleet } from './fleet.ts'
import { healthStore, saveHealth, type Proposal, type Store } from './skillHealthStore.ts'

export const DEFAULT_BUDGET = 10
export const autoBudget = () => {
  const b = Number(config.skillAutoBudgetUsd)
  return Number.isFinite(b) && b >= 0 && config.skillAutoBudgetUsd !== undefined ? b : DEFAULT_BUDGET
}
const monthOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 7)

/** This month's spend (a new month starts at nothing). */
export function autoState(s: Store = healthStore(), now = Date.now()) {
  if (!s.auto || s.auto.month !== monthOf(now)) s.auto = { month: monthOf(now), spentUsd: 0, done: s.auto?.done ?? {} }
  return s.auto
}

/** What every skill's runs cost the last 30 days, by name (the runs' own measured cost). */
export async function monthlyCosts(): Promise<Map<string, number>> {
  const [{ runs }, { withSkills }] = await Promise.all([import('./lifecycle.ts'), import('./skills.ts')])
  const out = new Map<string, number>()
  for (const r of await withSkills((await runs(30)).filter((r) => r.entity === 'job' || r.entity === 'exec')))
    for (const k of r.skills ?? []) out.set(k, (out.get(k) ?? 0) + (r.costUsd ?? 0))
  return out
}

/** A plan waiting on the owner: made on the skill as it is, not acted on. */
export const planWaits = (p: Proposal | undefined, hash?: string) =>
  !!p && p.status === 'pending' && !p.stale && !!p.plan && (!hash || !p.skillHash || p.skillHash === hash)

/**
 * The skills to analyse next, costliest first: an owned source's, run this month, Analyse allowed (no pull request of
 * its change open), no plan waiting, this version not read yet, and its analysis's cap still within the budget. Pure.
 */
export function pickAuto(
  s: Store,
  costs: Map<string, number>,
  o: {
    left: number
    canAnalyse: (p: Proposal | undefined, hash?: string, generated?: boolean) => { ok: boolean }
  },
) {
  const owned = new Set(s.places.filter((p) => p.kind === 'source' && p.owned).map((p) => p.key))
  const done = s.auto?.done ?? {}
  return Object.values(s.skills)
    .map((sk) => ({ key: sk.key, name: sk.name, hash: sk.hash, monthlyUsd: costs.get(sk.name) ?? 0 }))
    .filter(
      (x) =>
        owned.has(s.skills[x.key].place) &&
        x.monthlyUsd > 0 &&
        done[x.key] !== x.hash &&
        !planWaits(s.proposals[x.key]) &&
        o.canAnalyse(s.proposals[x.key], x.hash, s.skills[x.key].generated).ok &&
        budgetFor(x.monthlyUsd) <= o.left,
    )
    .sort((a, b) => b.monthlyUsd - a.monthlyUsd || a.key.localeCompare(b.key))
}

let going: Promise<string[]> | undefined
/**
 * Analyse the costliest skills, one at a time, until the budget is spent or none is left. Returns the keys analysed.
 * `analyse`, `costs` and `busy` are the real ones unless a test stands in.
 */
type AutoDeps = {
  s?: Store
  costs?: () => Promise<Map<string, number>>
  analyse?: (key: string) => Promise<unknown>
  busy?: () => boolean
}
export function autoAnalyse(o: AutoDeps = {}): Promise<string[]> {
  going ??= run(o).finally(() => {
    going = undefined
  })
  return going
}
async function run(o: AutoDeps): Promise<string[]> {
  if (fleet.elsewhere() || !fleet.mayWrite()) return []
  const R = await import('./skillHealthRun.ts')
  const s = o.s ?? healthStore()
  const analyse = o.analyse ?? ((k: string) => R.analyse(k, s))
  const busy = o.busy ?? R.analysingNow
  const costs = await (o.costs ?? monthlyCosts)()
  const did: string[] = []
  for (;;) {
    const a = autoState(s)
    const left = autoBudget() - a.spentUsd
    if (left <= 0 || busy()) break
    const next = pickAuto(s, costs, { left, canAnalyse: R.canAnalyse })[0]
    if (!next) break
    a.done[next.key] = next.hash // once a version, whatever comes of it
    const cap = budgetFor(next.monthlyUsd)
    try {
      await analyse(next.key)
      a.spentUsd += s.proposals[next.key]?.costUsd ?? cap
      did.push(next.key)
    } catch (e) {
      a.spentUsd += cap // what it may have cost before it failed
      console.warn(`skill auto-analyse ${next.name}:`, (e as Error).message)
    }
    saveHealth()
  }
  return did
}

/** The Inbox's line per skill whose plan is ready: what it saves a month, or the points it adds when it saves nothing. */
export type Ready = { key: string; name: string; monthlyUsd: number; points: number; edits: number; at: string }
export function readyPlans(s: Store = healthStore()): Ready[] {
  const owned = new Set(s.places.filter((p) => p.owned).map((p) => p.key))
  return Object.values(s.proposals)
    .filter((p) => owned.has(p.place) && planWaits(p, s.skills[p.key]?.hash) && s.skills[p.key])
    .map((p) => ({
      key: p.key,
      name: p.name,
      monthlyUsd: p.plan!.monthlyUsd,
      points: Math.max(0, Math.round((p.after?.overall ?? 0) - (s.skills[p.key].score?.overall ?? 0))),
      edits: p.hunks.filter((h) => h.tag !== 'keep' && h.decision !== 'reject').length,
      at: p.at,
    }))
    .filter((x) => x.edits > 0)
    .sort((a, b) => b.monthlyUsd - a.monthlyUsd || b.points - a.points || a.key.localeCompare(b.key))
}
