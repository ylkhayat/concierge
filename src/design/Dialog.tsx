// What takes the page over until it is answered: a Dialog in the middle (a form, a choice that needs room) or a Sheet
// from an edge (a reader, a detail on a phone: from the bottom; a panel of settings: from the right). Both are the
// browser's own modal <dialog>: the rest of the page is inert, so the focus can't leave it; Escape closes it; the
// focus goes back to where it was. Added here: a title that names it (required), the focus put on what the caller
// marks `data-autofocus` (else on the dialog itself, so a screen reader starts at its title), a click outside that
// closes it, an entrance and an exit, and for a bottom sheet a pull down and the phone's Back.
//
// Which one: a question with two answers about a thing on screen is a Confirm, on the control, not a Dialog. A list
// of actions is a Menu. Detail about a row opens in place. A Dialog is for what needs the reader's whole attention.
import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button.tsx'

const OUT = 200 // ms its content stays while it leaves (the exit transition in recipes.css)
// Sheets that own a history entry (`back`), the innermost last: the phone's Back closes that one only, not every sheet
// stacked under it. `selfBack`: the popstates we cause ourselves by taking an entry off, which close nothing.
const backs: { close: () => void }[] = []
let selfBack = 0
if (typeof addEventListener !== 'undefined')
  addEventListener('popstate', () => {
    if (selfBack) {
      selfBack--
      return
    }
    backs.pop()?.close()
  })
const lightDismiss = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype

type Props = {
  open: boolean
  /** it closed, whichever way (Escape, outside, its X, Back, a pull down): set `open` false */
  onClose: () => void
  title: ReactNode
  /** one line under the title: what this is about */
  description?: ReactNode
  children?: ReactNode
  /** its actions, at the bottom, the one to do last (on the right) */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  /** a sheet from the bottom: always nearly the whole height (a reader), not just as tall as its content */
  tall?: boolean
  /** false: it must be answered (only its own buttons close it). Rare: nearly everything can be backed out of. */
  dismissable?: boolean
}

function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissable = true,
  tall,
  edge,
  back,
}: Props & { edge?: 'bottom' | 'right'; back?: boolean }) {
  const id = 'dlg' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const box = useRef<HTMLDialogElement>(null),
    body = useRef<HTMLDivElement>(null)
  const [kept, setKept] = useState(open) // its content, kept while it leaves
  const [drag, setDrag] = useState(0)
  const entry = useRef(false) // a history entry of ours is on top (Back closes the sheet, not the page)
  const closed = useRef(onClose)
  closed.current = onClose
  const me = useRef({
    close: () => {
      entry.current = false
      closed.current()
    },
  })
  /** takes our history entry off, when it is still on (closed some way other than Back) */
  const release = () => {
    if (!entry.current) return
    entry.current = false
    const i = backs.indexOf(me.current)
    if (i >= 0) backs.splice(i, 1)
    selfBack++
    history.back()
  }

  useEffect(() => {
    const d = box.current
    if (!d) return
    if (open) {
      setKept(true)
      if (!d.open) {
        d.showModal()
        ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
      }
      if (back && !entry.current) {
        entry.current = true
        backs.push(me.current)
        history.pushState({ sheet: id }, '')
      }
      return
    }
    if (d.open) d.close()
    setDrag(0)
    release() // closed some other way than Back: take our entry off
    const t = setTimeout(() => setKept(false), OUT)
    return () => clearTimeout(t)
  }, [open, back, id])
  // gone while open: its entry goes with it (a moment later: development's mount, unmount, mount must not take it off)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      setTimeout(() => {
        if (!mounted.current) release()
      }, 0)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // a bottom sheet is pulled down from anywhere on it while its content is at the top
  useEffect(() => {
    const el = box.current
    if (!el || edge !== 'bottom' || !open || !dismissable) return
    let y0: number | undefined,
      last = 0,
      t0 = 0
    const start = (e: TouchEvent) => {
      const inBody = body.current?.contains(e.target as Node)
      if (
        inBody &&
        (body.current!.scrollTop > 0 || (e.target as HTMLElement).closest('[data-noswipe], textarea, input, pre'))
      ) {
        y0 = undefined
        return
      }
      y0 = e.touches[0].clientY
      last = 0
      t0 = Date.now()
    }
    const moved = (e: TouchEvent) => {
      if (y0 === undefined) return
      const dy = e.touches[0].clientY - y0
      if (dy <= 0) {
        if (last) {
          last = 0
          setDrag(0)
        }
        return
      }
      e.preventDefault() // the sheet moves, not the page behind it
      last = dy
      setDrag(dy)
    }
    const end = () => {
      if (y0 === undefined) return
      const fast = last > 40 && Date.now() - t0 < 250
      y0 = undefined
      if (last > 110 || fast) closed.current()
      else setDrag(0)
      last = 0
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', moved, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', moved)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [edge, open, dismissable])

  return (
    <dialog
      ref={box}
      aria-modal="true"
      aria-labelledby={`${id}t`}
      aria-describedby={description ? `${id}d` : undefined}
      tabIndex={-1}
      {...{ closedby: dismissable ? 'any' : 'none' }}
      data-edge={edge}
      data-size={size}
      data-tall={tall ? '' : undefined}
      data-dragging={drag ? '' : undefined}
      style={drag ? { translate: `0 ${drag}px` } : undefined}
      className="modal"
      // a dialog inside another (a sheet opened from a sheet): React bubbles its close and cancel up to the one around it
      onClose={(e) => {
        if (e.target === e.currentTarget) closed.current()
      }}
      onCancel={(e) => {
        if (e.target === e.currentTarget && !dismissable) e.preventDefault()
      }}
      // where the browser doesn't close a dialog on a click outside by itself: a press that lands on the dialog
      // element but outside its box is on the backdrop
      onPointerDown={(e) => {
        if (lightDismiss || !dismissable || e.target !== box.current) return
        const r = box.current.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.current.close()
      }}
    >
      {kept && (
        <>
          {edge === 'bottom' && (
            <span aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-fill-strong" />
          )}
          <header className="flex shrink-0 items-start gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0 flex-1">
              <h2 id={`${id}t`} className="text-reading font-semibold text-fg-1">
                {title}
              </h2>
              {description && (
                <p id={`${id}d`} className="mt-0.5 text-small text-fg-3">
                  {description}
                </p>
              )}
            </div>
            {dismissable && (
              <Button
                variant="ghost"
                size="sm"
                icon={X}
                label="Close"
                tipSide="bottom"
                className="-mr-1.5 -mt-0.5 pointer-coarse:-m-2 pointer-coarse:size-11"
                onClick={() => box.current?.close()}
              />
            )}
          </header>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 text-body text-fg-2">
            {children}
          </div>
          {footer && (
            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
              {footer}
            </footer>
          )}
        </>
      )}
    </dialog>
  )
}

/** In the middle of the page: a form, a choice that needs room. */
export const Dialog = (p: Props) => <Modal {...p} />

/** From an edge: `bottom` (a phone's sheet: pulled down to close; `back`: the phone's Back closes it too) or `right`
 *  (a panel beside the page). */
export const Sheet = ({ edge = 'bottom', ...p }: Props & { edge?: 'bottom' | 'right'; back?: boolean }) => (
  <Modal {...p} edge={edge} />
)
