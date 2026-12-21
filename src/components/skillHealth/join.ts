// The Skills view's one list: each skill the agents can load (its runs, from /skills/view) with its health (its six
// scores, findings and pending change, from /skills/health). Pure, so the page and its test read the same join.
import type { HealthView } from '../../../server/skillHealthRun.ts'

export type HealthRow = HealthView['skills'][number]
type Place = HealthView['places'][number]
type Kind = 'mine' | 'company' | 'source' | 'plugin'

/** The name the runs know a health row by: a plugin's skill is `<plugin>:<name>`, the rest their own name. */
export function usageName(h: Pick<HealthRow, 'name' | 'place'>, places: Pick<Place, 'key' | 'kind'>[]): string {
  const p = places.find((x) => x.key === h.place)
  return p?.kind === 'plugin' ? `${p.key.replace(/^plugin:/, '').split('@')[0]}:${h.name}` : h.name
}

/**
 * Each name's health row: the copy of its kind when it has one (a skill the runs read from a source, the source's),
 * else the one you can change (an owned source), then yours, then any.
 */
export function healthByName(view: Pick<HealthView, 'skills' | 'places'>, kinds: Map<string, Kind> = new Map()) {
  const rank = (h: HealthRow, name: string) => {
    const p = view.places.find((x) => x.key === h.place)
    if (!p) return 9
    if (p.kind === kinds.get(name)) return 0
    return p.owned ? 1 : p.kind === 'mine' ? 2 : 3
  }
  const out = new Map<string, HealthRow>()
  for (const h of view.skills) {
    const name = usageName(h, view.places)
    const had = out.get(name)
    if (!had || rank(h, name) < rank(had, name)) out.set(name, h)
  }
  return out
}

/** The health score's band, the one place it is defined: 80 and up is healthy, under 60 needs work. */
export const band = (score?: number) =>
  score === undefined
    ? ('idle' as const)
    : score >= 80
      ? ('ok' as const)
      : score >= 60
        ? ('wait' as const)
        : ('fail' as const)
export const BAND_LABEL = { ok: 'Healthy', wait: 'Watch', fail: 'Needs work', idle: 'Not checked' } as const

/** A change that waits on you: pending, made against the text as it is, with an edit left to take. */
export const waits = (h?: HealthRow) =>
  !!h?.proposal && h.proposal.status === 'pending' && !h.proposal.stale && h.proposal.edits - h.proposal.rejected > 0

/** The skills' health: the mean of their overall scores (each 0 to 100), the checked ones only. */
export const healthOf = (rows: (HealthRow | undefined)[]) => {
  const s = rows.flatMap((h) => (h?.score ? [h.score.overall] : []))
  return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : undefined
}

/**
 * Tokens spent loading skills over the period (each skill's tokens a load, times its runs), now and once every change
 * that waits is taken (a waiting skill counts at its size after the change).
 */
export function tokensNowAndAfter(
  rows: { name: string; runs: number; tokens?: number }[],
  health: Map<string, HealthRow>,
) {
  let now = 0,
    after = 0
  for (const r of rows) {
    const t = (r.tokens ?? 0) * r.runs
    const h = health.get(r.name)
    now += t
    after += waits(h) && h!.proposal!.tokensBefore ? (t * h!.proposal!.tokensAfter) / h!.proposal!.tokensBefore : t
  }
  return { now, after: Math.round(after) }
}

/** Rows a list shows before "more" where its height is not given (a narrow window, a page that scrolls). */
export const ROWS = 5
/**
 * How many rows a list shows: all of them when they fit in `room` px, else as many as fit with one row kept for
 * "N more". `room` undefined (the list's height is not given): ROWS.
 */
export function fitRows(total: number, room: number | undefined, rowH: number): number {
  if (room === undefined || !(rowH > 0)) return Math.min(total, ROWS)
  const n = Math.max(1, Math.floor((room + 0.5) / rowH))
  return total <= n ? total : Math.max(1, n - 1)
}

/** What "tokens a load" means, said wherever the number is (server/skillHealth.ts loadTokens computes it). */
export const TOKENS_A_LOAD =
  'Tokens a load: the size of the SKILL.md a run loads (a command: its one file), about 4 characters a token. Its references are read only when needed and are not counted.'
