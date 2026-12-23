// The one heading of every page: one height (--head-h, 48px), one line, nothing wraps, so the page
// below starts at the same y everywhere. Slots, left to right, always in this order:
//   lead     the way back, where the list is a pane of its own
//   crumb    where the page hangs: a repo, a plan, a ref (quiet, a chevron after it)
//   name     the title: a string is drawn at the title size; a node (an editable name) is the caller's
//   status   how the work stands, said once: a chip and one sentence (StatusLine). Or `sub`: one quiet line
//   tools    a view switch or a filter that belongs to the whole page (a Segmented, a Chip)
//   help, primary (at most ONE primary button), more (everything else that was a button: one menu)
import { ChevronRight, CircleHelp, Ellipsis } from 'lucide-react'
import './kit.css'
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SHELL_WIDE } from '../../design/bands.ts'
import { hide, showAt } from '../../design/pop.ts'
import { Button } from '../../design/Button.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { StatusLine, type Status } from './StatusLine.tsx'

/** The widest measure of a view's BODY with no list column (Agents, Standup): 1200px, from the heading's own left inset (never centred). The heading itself is not inside it: it spans the content area, at the inbox's x. */
export const PAGE = 'w-full max-w-300'

/** What a view is for and its keys: two or three quiet lines behind the "?" in its heading. */
export type Help = { what: ReactNode; keys?: [string, string][] }
/** The "?": a click opens a small panel with what the view is for and its keys (the same panel on hover would vanish on a click). */
function HelpTip({ help }: { help: Help }) {
  const id = 'help' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const btn = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  return (
    <>
      <Button
        ref={btn}
        variant="ghost"
        size="sm"
        icon={CircleHelp}
        label="About this view"
        tipSide="bottom"
        popoverTarget={id}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.preventDefault()
          if (pop.current?.matches(':popover-open')) hide(pop.current)
          else if (pop.current && btn.current) showAt(pop.current, btn.current, { side: 'bottom', align: 'end' })
        }}
      />
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="About this view"
        className="pop hidden w-72 max-w-full flex-col gap-2 open:flex rounded-ctl bg-surface-2 p-3 text-small shadow-e2"
      >
        <span>{help.what}</span>
        {help.keys && help.keys.length > 0 && (
          <span className="flex flex-col gap-1 border-t border-line pt-2">
            {help.keys.map(([k, d]) => (
              <span key={k} className="flex items-center justify-between gap-3 text-fg-3">
                <span className="min-w-0 wrap-break-word">{d}</span>
                <Kbd keys={k} />
              </span>
            ))}
          </span>
        )}
      </div>
    </>
  )
}

/** Keys for a view's rows: j / k walk the elements that say `data-nav` inside the box, Esc (when `back` is given) goes back to the list. Never while typing, under a dialog or a popover. */
export function useRowKeys(box: { current: HTMLElement | null }, back?: () => void, on = true) {
  const latest = useRef(back)
  latest.current = back
  useEffect(() => {
    if (!on) return
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('dialog[open], :popover-open')) return
      if (e.key === 'Escape' && latest.current) {
        latest.current()
        return
      }
      const down = e.key === 'j',
        up = e.key === 'k'
      if (!down && !up) return
      const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])].filter(
        (r) => r.offsetParent !== null,
      )
      if (!rows.length) return
      const at = rows.findIndex((r) => r === document.activeElement || r.contains(document.activeElement))
      const to =
        rows[Math.min(Math.max((at < 0 ? (down ? -1 : rows.length) : at) + (down ? 1 : -1), 0), rows.length - 1)]
      to.focus()
      to.scrollIntoView({ block: 'nearest' })
      e.preventDefault()
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [box, on])
}

/** The way back to a list that is a pane of its own: a view that has one provides it, and every heading under it starts with it. */
export const BackLead = createContext<ReactNode>(undefined)

export function PageHead({
  name,
  sub,
  primary,
  more,
  moreLabel = 'More',
  moreDot,
  lead,
  wrap,
  stack,
  fit,
  help,
  crumb,
  status,
  tools,
  className = '',
}: {
  /** what the view is for and its real keys, behind a quiet "?" */
  help?: Help
  /** where the page hangs, before its name: "acme/app", a plan's name */
  crumb?: ReactNode
  /** how the work stands: the page's ONE statement of it (a chip and a sentence). Takes the place of `sub` */
  status?: Status
  /** a control for the whole page, before its actions: a view switch, a filter */
  tools?: ReactNode

  /** the name and the one line under it are two lines of one block (a long title that gets the room, its status in full under it) */
  stack?: boolean
  /** a node name takes only the room it needs, so the one line after it follows it on the title's row (default: it holds a fixed share) */
  fit?: boolean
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
  const back = useContext(BackLead)
  lead ??= back
  return (
    <header className={`page-head ${className}`}>
      {lead}
      {crumb !== undefined && (
        <span className="page-head-crumb min-w-0 shrink">
          <span className="min-w-0 truncate">{crumb}</span>
          <ChevronRight aria-hidden className="size-3.5 text-fg-4" />
        </span>
      )}
      {stack ? (
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          {name}
          {sub !== undefined && <div className="min-w-0 truncate text-small leading-snug text-fg-3">{sub}</div>}
        </div>
      ) : (
        <>
          {typeof name === 'string' ? (
            <h1 className="type-title min-w-0 truncate">{name}</h1>
          ) : (
            <div className={`min-w-0 ${fit ? 'shrink max-w-sm' : `flex-1 ${wrap ? 'max-w-lg flex-3' : 'max-w-sm'}`}`}>
              {name}
            </div>
          )}
          {status ? (
            <StatusLine {...status} className="flex-1" />
          ) : (
            sub !== undefined && <div className="min-w-0 flex-1 truncate text-small text-fg-3">{sub}</div>
          )}
          {!status && sub === undefined && typeof name === 'string' && <span className="flex-1" />}
        </>
      )}
      {tools}
      {help && <HelpTip help={help} />}
      {primary}
      {more && more.length > 0 && (
        <span className="relative flex shrink-0">
          <Menu variant="ghost" icon={Ellipsis} label={moreLabel} items={more} side="bottom" align="end" />
          {moreDot && (
            <span aria-hidden className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-accent" />
          )}
        </span>
      )}
    </header>
  )
}

/** The width of a view's own box, read from the box itself (not the window): `box` is its ref. 0 until measured. */
export function useBoxWidth(box: { current: HTMLElement | null }) {
  const [w, setW] = useState(0)
  // (a layout effect: the first paint already has the width, so a page that lays itself out by it does not draw one shape and then another)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const f = () => setW(el.clientWidth)
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [box])
  return w
}

/** The width of a view's own box from which its list sits beside its item: where the shell is at `wide` and has its own
 *  list column (design/bands.ts: the band less the rail, from the tokens). Under it the list is a pane of its own. */
export const BESIDE = SHELL_WIDE
/** The list column's width, as the inbox's. */
export const LIST_W = { width: 'clamp(320px, 28%, 400px)' }
