// What the Alerts panel lists, made pure: each update as one line (its icon, source, words, detail), the lines of one
// item grouped, and the two filters. An update from an older server has only its text: it reads as that, with a
// neutral icon and no source, so old data still shows.
import {
  ACTIONS,
  isAction,
  sourceName,
  type Action,
  type AlertTone,
  type Source,
  type SourceKind,
} from '../../../shared/alerts.ts'
import type { Alert } from '../../../server/alerts.ts'

export type Update = Alert['updates'][number]
export type Filter = 'needs' | 'all'

/** An update you have not seen (the item was not looked at since it). */
export const isFresh = (a: Alert, u: Update) => !a.seen || u.at > a.seen
/** The item has something unseen. */
export const hasFresh = (a: Alert) => !a.seen || a.seen < a.at
/** The update is your move. */
export const needsMe = (u: Update) => u.needs ?? u.tone === 'you'

export type Line = {
  key: string
  at: string
  action?: Action
  tone: AlertTone
  needs: boolean
  fresh: boolean
  /** the lucide icon's name */ icon: string
  source: { kind: SourceKind; name: string; avatar?: string }
  words: string
  detail?: string
}

const TONE_ICON: Record<AlertTone, string> = { you: 'Hand', warn: 'CircleAlert', ok: 'CircleCheck', info: 'Info' }
const KIND_OF: Record<Alert['kind'], SourceKind> = { pr: 'github', ticket: 'linear', system: 'concierge' }

export function lineOf(a: Alert, u: Update, fresh: boolean): Line {
  const key = `${a.key}|${u.at}`
  if (u.action && isAction(u.action)) {
    const m = ACTIONS[u.action]
    const src: Source = u.source ?? { kind: KIND_OF[a.kind] }
    // a review says its verdict in the detail ("approved"): that is its words
    // (and a machine's ask says what it asks for)
    const said = u.action === 'review-posted' || u.action === 'machine-asks'
    const words =
      u.action === 'review-posted'
        ? u.detail || m.words
        : u.action === 'machine-asks'
          ? `asks ${u.detail || 'to join'}`
          : m.words
    return {
      key,
      at: u.at,
      action: u.action,
      tone: u.tone,
      needs: needsMe(u),
      fresh,
      icon: m.icon,
      source: { kind: src.kind, name: sourceName(src), avatar: src.avatar },
      words,
      detail: said ? undefined : u.detail,
    }
  }
  return {
    key,
    at: u.at,
    tone: u.tone,
    needs: needsMe(u),
    fresh,
    icon: TONE_ICON[u.tone] ?? 'Info',
    source: { kind: KIND_OF[a.kind], name: a.kind === 'system' ? 'Concierge' : a.kind === 'pr' ? 'PR' : 'Ticket' },
    words: u.text,
  }
}

export type Group = {
  key: string
  alert: Alert
  /** newest first: the fresh ones (or, for an item seen, its latest) */
  lines: Line[]
  /** a group: the item's title once and its lines under it (two or more fresh) */
  grouped: boolean
  /** the lines shown before "+N earlier" */
  shown: Line[]
  earlier: number
  at: string
  needs: boolean
  seen: boolean
}
const SHOWN = 3

/** The panel's list: "Needs you" is the items with a fresh update that is your move (just those updates); "All" is
 *  every item with something unseen (all its unseen updates), then the ones you saw, each as its latest, dimmed. */
export function groupsOf(alerts: Alert[], filter: Filter): Group[] {
  const out: Group[] = []
  for (const a of alerts) {
    if (!a.updates.length) continue
    const fresh = a.updates.filter((u) => isFresh(a, u))
    let lines: Line[]
    if (filter === 'needs') lines = fresh.filter(needsMe).map((u) => lineOf(a, u, true))
    else lines = fresh.length ? fresh.map((u) => lineOf(a, u, true)) : [lineOf(a, a.updates.at(-1)!, false)]
    if (!lines.length) continue
    lines.sort((x, y) => y.at.localeCompare(x.at))
    const grouped = lines.length > 1 && lines[0].fresh
    out.push({
      key: a.key,
      alert: a,
      lines,
      grouped,
      shown: grouped ? lines.slice(0, SHOWN) : lines.slice(0, 1),
      earlier: grouped ? Math.max(0, lines.length - SHOWN) : 0,
      at: lines[0].at,
      needs: lines.some((l) => l.needs && l.fresh),
      seen: !lines[0].fresh,
    })
  }
  return out.sort((x, y) => Number(x.seen) - Number(y.seen) || y.at.localeCompare(x.at))
}

/** How many items need you, and how many others have something unseen (the rail's badge and its quiet dot). */
export function countsOf(alerts: Alert[]): { needs: number; other: number } {
  let needs = 0,
    other = 0
  for (const a of alerts) {
    const fresh = a.updates.filter((u) => isFresh(a, u))
    if (!fresh.length) continue
    if (fresh.some(needsMe)) needs++
    else other++
  }
  return { needs, other }
}

/** The filter the panel opens on: what needs you when something does. */
export const startFilter = (alerts: Alert[]): Filter => (countsOf(alerts).needs > 0 ? 'needs' : 'all')
