// The one heading of every view in the new design: the title at the inbox's size, baseline and inset, an optional
// one-line subtitle, and at the right at most ONE primary button and one "more" menu. A fixed height (h-14, the
// inbox's), one line, nothing wraps: the page below starts at the same y on every view.
import { Ellipsis } from 'lucide-react'
import './kit.css'
import { useEffect, useState, type ReactNode } from 'react'
import { Menu, type MenuItem } from '../../design/Menu.tsx'

/** The widest measure of a view's content with no list column (Agents, Standup): 1200px, centred; the heading and the content inside it both start 20px in. */
export const PAGE = 'mx-auto w-full max-w-300'

export function PageHead({ name, sub, primary, more, moreLabel = 'More', moreDot, lead, wrap, stack, className = '' }: {
  /** the name and the one line under it are two lines of one block (a long title that gets the room, its status in full under it) */
  stack?: boolean
  /** a dot on the "more" menu: something in it waits for you (the label says what) */
  moreDot?: boolean
  /** the name may take two lines and more of the row (a long title in a narrow window) */
  wrap?: boolean
  /** the view's name; a node (the open plan's editable name) when the view's own name is the list column's heading */
  name: ReactNode
  /** a control before the title: the way back to the list when it is a pane of its own */
  lead?: ReactNode
  /** one quiet line after the title: where you are in the view, or what it holds */
  sub?: ReactNode
  /** the ONE primary button (a kit Button, variant primary) */
  primary?: ReactNode
  /** everything else that was a button: one menu */
  more?: MenuItem[]
  moreLabel?: string
  className?: string
}) {
  return (
    <header className={`flex h-14 min-w-0 shrink-0 items-center gap-3 px-5 ${className}`}>
      {lead}
      {stack ? <div className="flex min-w-0 flex-1 flex-col justify-center">{name}{sub !== undefined && <div className="min-w-0 truncate text-small leading-snug text-fg-3">{sub}</div>}</div> : <>
      {typeof name === 'string' ? <h1 className="shrink-0 text-title font-semibold text-fg-1">{name}</h1> : <div className={`min-w-0 flex-1 ${wrap ? 'max-w-lg flex-3' : 'max-w-sm'}`}>{name}</div>}
      {sub !== undefined && <div className="min-w-0 flex-1 truncate text-small text-fg-3">{sub}</div>}
      {sub === undefined && typeof name === 'string' && <span className="flex-1" />}
      </>}
      {primary}
      {more && more.length > 0 && <span className="relative flex shrink-0">
        <Menu variant="ghost" icon={Ellipsis} label={moreLabel} items={more} side="bottom" align="end" />
        {moreDot && <span aria-hidden className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-accent" />}
      </span>}
    </header>
  )
}

/** The width of a view's own box, read from the box itself (not the window): `box` is its ref. 0 until measured. */
export function useBoxWidth(box: { current: HTMLElement | null }, on = true) {
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!on || !el) return
    const f = () => setW(el.clientWidth)
    f()
    const ro = new ResizeObserver(f); ro.observe(el)
    return () => ro.disconnect()
  }, [box, on])
  return w
}

/** The width at which a view's list sits beside its item (the shell's 1100px, less its 80px rail). Under it the list is a pane of its own. */
export const BESIDE = 1020
/** The list column's width, as the inbox's. */
export const LIST_W = { width: 'clamp(320px, 28%, 400px)' }
