// A list row as a real link: a plain click opens it in place (as before), while the browser's own ways work as with any
// link: Cmd/Ctrl-click or a middle click for a new tab, Shift-click for a new window, right-click "Open in new tab", and
// the address shown on hover. Anything clickable inside a row must call preventDefault, or the click follows the link too.
import type { MouseEvent } from 'react'
import { enc } from './lib.ts'

/** Where a PR, a stack or a ticket opens: its page's address, the current filters kept. */
export const hrefOf = (kind: 'pr' | 'ticket', id: string) =>
  `${kind === 'ticket' ? '/ship' : '/review'}${location.search}#${enc(id)}`

/** The props that make an element a link to `href` whose plain click calls `open`; `off`: shown, not openable (no address). */
export function linkTo(href: string, open: () => void, off = false) {
  return {
    href: off ? undefined : href,
    'aria-disabled': off || undefined,
    draggable: false,
    onClick: (e: MouseEvent) => {
      if (off) {
        e.preventDefault()
        return
      }
      // the browser's own: a new tab or window
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      open()
    },
  }
}
