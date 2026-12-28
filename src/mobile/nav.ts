// What is stacked over a tab's root on the phone (a pushed page, a sheet), each with an entry in the history, so the
// phone's Back, the edge swipe, a "‹ Back" and a sheet pulled down all close the same way: history.back(), and the
// popstate closes whatever lies above the entry it lands on. Layers are pushed from event handlers (never from an
// effect), so development's double mount pushes nothing twice.
//
// The kit's own sheets (design/Dialog.tsx with `back`) keep entries of theirs ({ sheet }) on top of ours: a popstate
// that lands on one of those is theirs, not ours.

//
// A page and a tab have the addresses the desktop shell gives them (next/shell/route.ts), so a link opens what it
// names, a reload stays where it was, and an address copied here opens the same thing on a computer.
import { kindOfId, routeOf } from '../next/shell/route.ts'

type Layer = { close: () => void }
const layers: Layer[] = []

export type Tab = 'inbox' | 'tickets' | 'prs' | 'read' | 'agents'
/** What can be open over a tab: a pull request, a ticket, a pull request to read, or Standup (one page: its id is ''). */
export type At = { kind: 'pr' | 'ticket' | 'read' | 'standup'; id: string }
const TAB_PATH: Record<Tab, string> = {
  inbox: '/inbox',
  tickets: '/ship',
  prs: '/review',
  read: '/read',
  agents: '/running',
}
export const TAB_OF: Record<At['kind'], Tab> = { ticket: 'tickets', pr: 'prs', read: 'read', standup: 'inbox' }

/** The address of a tab, or of what is open over it. */
export const addressOf = (at: Tab | At) =>
  typeof at === 'string'
    ? TAB_PATH[at]
    : at.kind === 'standup'
      ? '/standup'
      : `${TAB_PATH[TAB_OF[at.kind]]}#${encodeURIComponent(at.id)}`

/** What an address opens on the phone: its tab, and the item it names. Nothing for a place the phone has no page for
 *  (Plans, Settings) and for the plain address: the tab you were on. A stack's link opens the item it is named after. */
export function openedBy(pathname: string, hash: string): { tab?: Tab; at?: At } {
  const { dest, selected, kind } = routeOf(pathname, hash)
  if (dest === 'standup') return { tab: TAB_OF.standup, at: { kind: 'standup', id: '' } }
  if (dest === 'agents') return { tab: 'agents' }
  if (dest !== 'work' && dest !== 'inbox') return {}
  const place = pathname.split('/')[1],
    read = place === 'read'
  if (!selected && place === 'inbox') return { tab: 'inbox' }
  if (!selected) return kind ? { tab: read ? 'read' : kind === 'pr' ? 'prs' : 'tickets' } : {}
  const at: At = {
    kind: kindOfId(selected) === 'ticket' ? 'ticket' : read ? 'read' : 'pr',
    id: selected.replace(/^(stack:)?(ticket:)?/, ''),
  }
  return { tab: TAB_OF[at.kind], at }
}

/** How many layers a popstate onto `state` leaves open: undefined when the entry is another's (a kit sheet). */
export function depthOf(state: unknown): number | undefined {
  if (state && typeof state === 'object') {
    const s = state as { iosDepth?: unknown; sheet?: unknown }
    if (typeof s.iosDepth === 'number') return s.iosDepth
    if (s.sheet !== undefined) return undefined
  }
  return 0
}

if (typeof addEventListener !== 'undefined')
  addEventListener('popstate', (e) => {
    const d = depthOf(e.state)
    if (d === undefined) return
    while (layers.length > d) layers.pop()!.close()
    if (!d && root) history.replaceState({ iosDepth: 0 }, '', root)
    root = undefined
  })

/** Put a layer on top; `close` runs when Back reaches below it. `address`: a page's own; a sheet keeps the page's. */
export function push(close: () => void, address?: string) {
  layers.push({ close })
  history.pushState({ iosDepth: layers.length }, '', address)
}

/** Put a layer in the place of the top one, on its entry (a page that a menu opened): one Back leaves both. */
export function instead(close: () => void, address: string) {
  layers.pop()?.close()
  layers.push({ close })
  history.replaceState({ iosDepth: layers.length }, '', address)
}

/** The page the app was opened on, by a link or a reload. A link gets its tab's entry under it, so Back has somewhere
 *  to go; after a reload the entries under it are still in the history, and only their layers are gone. */
export function begin(close: () => void, tab: string, address: string) {
  if (layers.length) return // development's second mount
  const under = depthOf(history.state) ?? 0
  if (under) {
    for (let i = 1; i < under; i++) layers.push({ close: () => {} })
    layers.push({ close })
    return
  }
  history.replaceState({ iosDepth: 0 }, '', tab)
  push(close, address)
}

/** Close the top layer (as Back does). */
export const back = () => history.back()

let root: string | undefined // the address the root takes once the way back to it is done
/** Close every layer (a tab switched): one step back through all their entries. `address`: the tab now at the root. */
export function backToRoot(address?: string) {
  if (layers.length) {
    root = address
    history.go(-layers.length)
  } else if (address) history.replaceState({ iosDepth: 0 }, '', address)
}

export const depth = () => layers.length
