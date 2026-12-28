// How what the server says is news (server/notices.ts) reaches you: a desktop notification when Concierge is not in front
// of you, a toast when it is and you are on another page, nothing in the Inbox or on the item itself, which show it. Two
// switches, kept per browser (Settings, Preferences), say for what a notification goes out. The decision is pure
// (`reach`); the rest reads the browser and acts. Permission is asked from the switches, never on load.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { toast as sonner } from 'sonner'
import type { Notice } from '../../../server/notices.ts'
import { focusBlock } from '../../deskTime.ts'

/** Something new waits on you; something you started failed. */
export type Prefs = Record<Notice['why'], boolean>
export type Permission = NotificationPermission | 'unsupported'
export type Env = {
  /** the tab is hidden or the window is not in front */ away: boolean
  /** what you look at shows it: its own page, or the Inbox */ shown: boolean
  permission: Permission
  prefs: Prefs
  /** a focus block: nothing interrupts */ held?: boolean
}
export type Reach = 'desktop' | 'toast' | 'none'

/** How one piece of news reaches you. */
export function reach(n: Pick<Notice, 'why'>, env: Env): Reach {
  if (env.held) return 'none'
  if (env.away) return env.permission === 'granted' && env.prefs[n.why] ? 'desktop' : 'none'
  return env.shown ? 'none' : 'toast'
}

/** Whether the page in front shows it: its own page; the Inbox, but for a run that is of no work there. */
export const shownBy = (n: Pick<Notice, 'key'>, at: { item?: string; inbox: boolean }) =>
  n.key === at.item || (at.inbox && !n.key.startsWith('run:'))

/** The switches as this browser kept them. Before there were two, there was one, for everything: on is both on. */
export function prefsOf(kept: string | null): Prefs {
  try {
    const v = JSON.parse(kept ?? 'null') as (Partial<Prefs> & { on?: boolean }) | null
    return { waits: v?.waits ?? !!v?.on, failed: v?.failed ?? !!v?.on }
  } catch {
    return { waits: false, failed: false }
  }
}

const MARK = { waits: '#d99a2b', failed: '#e0584f' } as const
/** A small round mark in its colour, as the notification's icon. */
export const iconOf = (why: Notice['why']) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="${MARK[why]}"/></svg>`)}`

// ── the browser's side ────────────────────────────────────────────────────────────────────────────────────────────
const KEY = 'notify:prefs'
const subs = new Set<() => void>()
const told = () => subs.forEach((f) => f())
const listen = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
let cached: Prefs | undefined
export function readPrefs(): Prefs {
  if (cached) return cached
  let kept: string | null = null
  try {
    kept = localStorage.getItem(KEY)
  } catch {
    /* private window: as if nothing was chosen */
  }
  return (cached = prefsOf(kept))
}
function writePrefs(next: Prefs) {
  cached = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private window: it lasts until the page does */
  }
  told()
}
export const usePrefs = () => useSyncExternalStore(listen, readPrefs)
export const permissionNow = (): Permission =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
export const usePermission = () => useSyncExternalStore(listen, permissionNow)

/** One switch. On asks the browser, if it was not asked; it stays off when the browser says no. */
export async function setNotify(why: Notice['why'], on: boolean) {
  if (on && permissionNow() === 'default') await Notification.requestPermission()
  writePrefs({ ...readPrefs(), [why]: on && permissionNow() === 'granted' })
}

const desktop = (n: Notice, open?: () => void) => {
  const shown = new Notification(n.title, { body: n.body, tag: `${n.key}|${n.at}`, icon: iconOf(n.why) })
  shown.onclick = () => {
    window.focus()
    open?.()
    shown.close()
  }
}
/** One of them now, to see that they come through. */
export const sendTest = () =>
  desktop({
    key: 'test',
    at: String(Date.now()),
    why: 'waits',
    title: 'Notifications work',
    body: 'Sent from Settings.',
  })

/** Says each piece of news as it comes. What was there when the page opened is not news. */
export function useNotifier(
  notices: Notice[] | undefined,
  ctx: { open: (n: Notice) => void; at: { item?: string; inbox: boolean } },
) {
  const since = useRef<string | undefined>(undefined),
    run = useRef(ctx)
  run.current = ctx
  useEffect(() => {
    if (!notices) return
    const from = since.current
    since.current = notices.reduce((m, n) => (n.at > m ? n.at : m), from ?? '')
    if (from === undefined) return
    for (const n of notices) {
      if (n.at <= from) continue
      const how = reach(n, {
        away: document.hidden || !document.hasFocus(),
        shown: shownBy(n, run.current.at),
        permission: permissionNow(),
        prefs: readPrefs(),
        held: !!focusBlock(),
      })
      const open = () => run.current.open(n)
      if (how === 'desktop') desktop(n, open)
      else if (how === 'toast')
        (n.why === 'failed' ? sonner.error : sonner.warning)(n.title, {
          id: `${n.key}|${n.at}`,
          description: n.body,
          duration: 8000,
          action: { label: 'Open', onClick: open },
        })
    }
  }, [notices])
}
