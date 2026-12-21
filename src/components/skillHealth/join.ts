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

/** The Skills list's tabs: yours (the sources you added, and yours on this machine only), your organization's, the rest. */
export type Tab = 'yours' | 'org' | 'other'
export const LOCAL_GROUP = 'On this machine only'
/**
 * Where a skill sits in the list: its tab and its group (a source by its name, a plugin by its name), and the group's
 * order. A plugin's skill (`plugin:name`) is never yours unless its files live in a source you added.
 */
export function tabOf(
  r: { name: string; source: Kind },
  h: (Pick<HealthRow, 'place'> & { local?: boolean; home?: string }) | undefined,
  places: Pick<Place, 'key' | 'kind' | 'label'>[],
): { tab: Tab; group: string; order: number } {
  const p = h && places.find((x) => x.key === h.place)
  const sources = places.filter((x) => x.kind === 'source')
  if (p?.kind === 'source') return { tab: 'yours', group: p.label, order: sources.indexOf(p) }
  if (r.source === 'company') return { tab: 'org', group: 'Organization', order: 0 }
  const plugin = r.name.includes(':') ? r.name.split(':')[0] : undefined
  if (p?.kind === 'plugin' || plugin) {
    const g = plugin ?? p!.label.replace(/^plugin:/, '').split('@')[0]
    return { tab: 'other', group: g, order: 0 }
  }
  if (p?.kind === 'mine' || r.source === 'mine' || r.source === 'source') {
    // yours, tracked in a checkout of a source you added: that source's group; in none: this machine only
    const home = h?.home && sources.find((x) => x.label === h.home)
    if (home) return { tab: 'yours', group: home.label, order: sources.indexOf(home) }
    if (h?.home) return { tab: 'other', group: h.home, order: 0 }
    if (r.source === 'source') return { tab: 'yours', group: 'From your sources', order: sources.length }
    if (h?.local) return { tab: 'yours', group: LOCAL_GROUP, order: sources.length + 1 }
  }
  return { tab: 'other', group: 'Other', order: 0 }
}
