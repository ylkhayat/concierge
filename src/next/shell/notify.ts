// One place that says "something ended or needs you": a desktop notification when the tab is hidden or the window is
// not in front, a toast (with Open) when you are in the app but on another item, nothing when you are on that item
// (the page shows it). The decision is pure (`decide`); the hook below only reads the browser and acts. Permission is
// asked once, from the switch in the Alerts panel (never on load). Starting is not an end: `run-started` never notifies.
// A bookmarked item (an update with `pin`) notifies even when its category is off.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { toast as sonner } from 'sonner'
import { ACTIONS, CATEGORIES, isAction, sentence, statusTone, type Category } from '../../../shared/alerts.ts'
import type { Alert } from '../../../server/alerts.ts'
import { focusBlock } from '../../deskTime.ts'
import { needsMe, type Update } from './alertRows.ts'

export type Prefs = { on: boolean; cats: Record<Category, boolean> }
/** All categories on: the ends and the needs. (What starts is never one.) */
export const DEFAULT_PREFS: Prefs = {
  on: false,
  cats: Object.fromEntries(CATEGORIES.map((c) => [c.id, true])) as Record<Category, boolean>,
}
export type Permission = NotificationPermission | 'unsupported'
export type Env = {
  /** the tab is hidden or the window is not in front */ away: boolean
  /** you are looking at this very item */ onItem: boolean
  permission: Permission
  prefs: Prefs
  /** a focus block: they wait in the panel */ held?: boolean
}
export type Decision = 'desktop' | 'toast' | 'none'
export const tagOf = (a: Alert, u: Update) => `${a.key}|${u.at}`

/** Is this update one that notifies at all, given the categories? */
export function wanted(u: Update, prefs: Prefs): boolean {
  if (u.pin) return true // a bookmarked item: always
  if (!u.action || !isAction(u.action)) return u.tone === 'you' && prefs.cats.needs // an older update: only when it needs you
  const m = ACTIONS[u.action]
  return m.notifies && (prefs.cats[m.category] || (needsMe(u) && prefs.cats.needs))
}

/** How one update reaches you. `told` holds the tags already shown, so nothing repeats (several tabs, a re-render). */
export function decide(a: Alert, u: Update, env: Env, told: ReadonlySet<string> = new Set()): Decision {
  if (told.has(tagOf(a, u))) return 'none'
  if (u.action === 'run-started') return 'none'
  if (env.held || !wanted(u, env.prefs)) return 'none'
  if (env.away) return env.permission === 'granted' && (env.prefs.on || !!u.pin) ? 'desktop' : 'none'
  return env.onItem ? 'none' : 'toast'
}

/** The words: the title says who and what in a few words; the body the item and the gist. */
export function wordsOf(a: Alert, u: Update): { title: string; body: string } {
  if (u.action && isAction(u.action)) {
    // a review's verdict is its words ("lee approved"); any other action's detail is the gist, on the body's second line
    const review = u.action === 'review-posted',
      item = a.kind === 'system' ? '' : `${a.label} ${a.title}`
    return {
      title: sentence(u.action, u.source, review ? u.detail : undefined),
      body: [item, review ? '' : u.detail].filter(Boolean).join('\n'),
    }
  }
  return a.kind === 'system'
    ? { title: a.title, body: u.text }
    : { title: `${a.label} ${u.tone === 'you' ? 'needs you' : 'changed'}`, body: `${a.title}\n${u.text}` }
}

const MARK = { wait: '#d99a2b', fail: '#e0584f', ok: '#3fae6a', idle: '#8a8f98' } as const
/** A small round mark in the tone's colour, as the notification's icon. */
export const iconOf = (tone: keyof typeof MARK) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="${MARK[tone]}"/></svg>`)}`

// ── the browser's side: the switch's state, kept per browser ──────────────────────────────────────────────────────
const KEY = 'notify:prefs'
const subs = new Set<() => void>()
let cached: Prefs | undefined
export function readPrefs(): Prefs {
  if (cached) return cached
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null
    cached = { on: !!v?.on, cats: { ...DEFAULT_PREFS.cats, ...v?.cats } }
  } catch {
    cached = DEFAULT_PREFS
  }
  return cached
}
export function writePrefs(next: Prefs) {
  cached = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private window: it lasts until the page does */
  }
  subs.forEach((f) => f())
}
export const usePrefs = () =>
  useSyncExternalStore((f) => {
    subs.add(f)
    return () => {
      subs.delete(f)
    }
  }, readPrefs)
export const permissionNow = (): Permission =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
const permSubs = new Set<() => void>()
export const usePermission = () =>
  useSyncExternalStore((f) => {
    permSubs.add(f)
    return () => {
      permSubs.delete(f)
    }
  }, permissionNow)

/** The switch: on (asks the browser once, if it has not been asked), or off. Returns what it ended as. */
export async function setNotify(on: boolean): Promise<'on' | 'off' | 'blocked' | 'unsupported'> {
  if (!on) {
    writePrefs({ ...readPrefs(), on: false })
    return 'off'
  }
  let p = permissionNow()
  if (p === 'unsupported') return 'unsupported'
  if (p === 'default') p = await Notification.requestPermission()
  permSubs.forEach((f) => f())
  if (p !== 'granted') {
    writePrefs({ ...readPrefs(), on: false })
    return p === 'denied' ? 'blocked' : 'off'
  }
  writePrefs({ ...readPrefs(), on: true })
  return 'on'
}
/** A bookmark's click asks for the permission too (once), through the same switch. */
export function askOnBookmark() {
  if (permissionNow() === 'default') void setNotify(true)
}

export const isAway = () => document.hidden || !document.hasFocus()
const told = new Set<string>()

/** Watches the alerts for new updates and raises each one the way `decide` says. Pre-existing ones are not announced. */
export function useNotifier(alerts: Alert[], ctx: { open: (a: Alert) => void; onItem: (a: Alert) => boolean }) {
  const since = useRef<string | undefined>(undefined)
  const prefs = usePrefs()
  const run = useRef(ctx)
  run.current = ctx
  useEffect(() => {
    const newest = alerts.reduce((m, a) => (a.at > m ? a.at : m), '')
    const from = since.current
    since.current = newest > (from ?? '') ? newest : from
    if (from === undefined) return
    for (const a of alerts)
      for (const u of a.updates) {
        if (u.at <= from) continue
        const env: Env = {
          away: isAway(),
          onItem: run.current.onItem(a),
          permission: permissionNow(),
          prefs,
          held: !!focusBlock(),
        }
        const how = decide(a, u, env, told)
        if (how === 'none') continue
        told.add(tagOf(a, u))
        const { title, body } = wordsOf(a, u)
        if (how === 'desktop') {
          const n = new Notification(title, { body, tag: tagOf(a, u), icon: iconOf(statusTone(u)) })
          n.onclick = () => {
            window.focus()
            run.current.open(a)
            n.close()
          }
        } else {
          const tone = statusTone(u)
          const show =
            tone === 'ok'
              ? sonner.success
              : tone === 'fail'
                ? sonner.error
                : u.tone === 'warn'
                  ? sonner.warning
                  : sonner
          show(title, {
            id: tagOf(a, u),
            description: body,
            duration: 8000,
            action: { label: 'Open', onClick: () => run.current.open(a) },
          })
        }
      }
  }, [alerts]) // eslint-disable-line react-hooks/exhaustive-deps -- prefs are read when an update arrives
}
