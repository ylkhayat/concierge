// What is stacked over a tab's root on the phone (a pushed page, a sheet), each with an entry in the history, so the
// phone's Back, the edge swipe, a "‹ Back" and a sheet pulled down all close the same way: history.back(), and the
// popstate closes whatever lies above the entry it lands on. Layers are pushed from event handlers (never from an
// effect), so development's double mount pushes nothing twice.
//
// The kit's own sheets (design/Dialog.tsx with `back`) keep entries of theirs ({ sheet }) on top of ours: a popstate
// that lands on one of those is theirs, not ours.

type Layer = { close: () => void }
const layers: Layer[] = []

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
  })

/** Put a layer on top; `close` runs when Back reaches below it. */
export function push(close: () => void) {
  layers.push({ close })
  history.pushState({ iosDepth: layers.length }, '')
}

/** Close the top layer (as Back does). */
export const back = () => history.back()

/** Close every layer (a tab switched): one step back through all their entries. */
export function backToRoot() {
  if (layers.length) history.go(-layers.length)
}

export const depth = () => layers.length
