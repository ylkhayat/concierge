// The body of a page as panes side by side: list | main | side | context. The stage's width decides which stand:
//   narrow (<700)   one pane: the list, or the main one when `open`; side and context are sheets the page offers
//   mid (700-1099)  the same, with the side pane beside the main one
//   wide (1100+)    list (360) beside main beside side (320)
//   ultra (1700+)   and the context pane (352); the list a step wider (420)
// Widths are tokens (--list-w, --side-pane-w, --context-w): a pane never takes a percentage. The main pane takes the
// rest; what is read inside it goes on a `Col` (720px, centred), a board or a table takes the whole pane. Decided by
// container queries (design/frame.css): nothing is measured, nothing is drawn twice. A hairline parts two panes.
import type { ReactNode } from 'react'
import './kit.css'

export function Panes({
  list,
  side,
  context,
  open,
  children,
  className = '',
}: {
  /** the list pane (a <Pane>'s content): beside the main pane from wide, alone under it until an item is `open` */
  list?: ReactNode
  /** a side pane, from mid: the picture beside a board, a conversation */
  side?: ReactNode
  /** the context pane, at ultra only: details, properties, a summary. Under ultra the page offers it as a Sheet */
  context?: ReactNode
  /** an item is open: under wide, the main pane stands in the list's place */
  open?: boolean
  /** the main pane */
  children: ReactNode
  className?: string
}) {
  return (
    <div className="stage flex flex-1">
      <div data-list={list ? '' : undefined} data-open={open ? '' : undefined} className={`panes ${className}`}>
        {list && <div className="pane pane-list">{list}</div>}
        {/* the chat box's stage (dock/place.ts): the main pane, and the side pane with it, so opening it moves nothing */}
        <div className="pane pane-main" data-dock-stage="">
          {children}
        </div>
        {side && (
          <aside className="pane pane-side" data-dock-with="">
            {side}
          </aside>
        )}
        {context && <aside className="pane pane-context">{context}</aside>}
      </div>
    </div>
  )
}

/** A pane's heading: 36px, its name at the left, its few controls (icon buttons, 24px) at the right. */
export const PaneHead = ({
  children,
  end,
  className = '',
}: {
  children: ReactNode
  end?: ReactNode
  className?: string
}) => (
  <div className={`pane-head ${className}`}>
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {end !== undefined && <span className="flex shrink-0 items-center gap-1">{end}</span>}
  </div>
)

/** The part of a pane that scrolls (the page's one scroll region). `dock`: it ends clear of the chat box. */
export const PaneScroll = ({
  children,
  dock,
  className = '',
}: {
  children: ReactNode
  dock?: boolean
  className?: string
}) => <div className={`pane-scroll ${dock ? 'dock-clear' : ''} ${className}`}>{children}</div>
