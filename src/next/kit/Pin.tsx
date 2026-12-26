// A pin: a small button on a thing that opens a panel beside it and leaves it open (a note on a box, as a comment
// pin does on a canvas). Unlike <Pop>, several stay open at once: nothing closes a pin but its own button, its Close,
// or Escape (the one the focus is in, else the one opened last). Whoever holds it may open it too (`open`, `onOpen`:
// a click on the thing itself). Opened, the focus goes to its first field. It follows
// the thing it is on (pop.ts anchors it) and is gone with it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { Button, IconButton } from '../../design/Button.tsx'
import { hide, showAt, type Place } from '../../design/pop.ts'

// the pins that are open, oldest first: Escape closes one, before anything else on the page hears the key
const open: { el: HTMLElement; close: () => void }[] = []
if (typeof window !== 'undefined')
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !open.length) return
      const at = open.find((p) => p.el.contains(document.activeElement)) ?? open.at(-1)!
      e.preventDefault()
      e.stopImmediatePropagation()
      at.close()
    },
    true,
  )

export function Pin({
  icon,
  label,
  name,
  count,
  children,
  place = { side: 'right', align: 'start' },
  open: held,
  onOpen,
  by,
  close = true,
}: {
  icon: LucideIcon
  /** what the button does, said on hover and to a screen reader */
  label: string
  /** the panel's accessible name */
  name: string
  /** how many it holds: shown beside the icon, and the pin stays in sight */
  count?: number
  children: ReactNode
  place?: Place
  /** held by the caller: open or not, with `onOpen` told every change. Left out, the pin holds it itself. */
  open?: boolean
  onOpen?: (open: boolean) => void
  /** the thing it is a sheet of (a selector of an ancestor, a card): the panel hangs under it, as wide as it, in its
   *  surface, so the two read as one object and the thing itself stays readable. Left out: a panel beside the button. */
  by?: string
  /** its own Close in the corner (default). False when what it holds has one. */
  close?: boolean
}) {
  const id = 'pin' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const btn = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const [own, setOwn] = useState(false)
  const on = held ?? own
  const now = useRef({ place, onOpen, by })
  now.current = { place, onOpen, by }
  const setOn = (v: boolean) => {
    setOwn(v)
    now.current.onOpen?.(v)
  }
  const set = useRef(setOn)
  set.current = setOn
  useLayoutEffect(() => {
    const el = pop.current,
      b = btn.current
    if (!on || !el || !b) return
    const host = now.current.by ? b.closest<HTMLElement>(now.current.by) : null
    if (host) showAt(el, host, { side: 'bottom', align: 'start' })
    else showAt(el, b, now.current.place)
    el.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
    const me = {
      el,
      close: () => {
        set.current(false)
        b.focus({ preventScroll: true })
      },
    }
    open.push(me)
    return () => {
      open.splice(open.indexOf(me), 1)
      hide(el)
    }
  }, [on])
  useEffect(() => {
    const el = pop.current
    return () => hide(el)
  }, [])
  const act = {
    ref: btn,
    size: 'sm' as const,
    icon,
    label,
    'aria-expanded': on,
    'aria-controls': id,
    'aria-haspopup': 'dialog' as const,
    'data-pin': on ? 'open' : count ? 'kept' : '',
    onPointerDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onDoubleClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation()
      setOn(!on)
    },
  }
  return (
    <>
      {count ? (
        <Button variant="ghost" {...act}>
          {count}
        </Button>
      ) : (
        <IconButton {...act} />
      )}
      <div
        ref={pop}
        id={id}
        popover="manual"
        role="dialog"
        aria-label={name}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className={`pop pin hidden max-h-96 max-w-full flex-col gap-2 overflow-y-auto p-3 text-small shadow-e2 open:flex ${by ? 'pin-sheet' : 'w-80 rounded-ctl'}`}
      >
        {on && children}
        {on && close && (
          <span className="pin-close">
            <IconButton size="sm" icon={X} label="Close (Esc)" onClick={() => setOn(false)} />
          </span>
        )}
      </div>
    </>
  )
}
