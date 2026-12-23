// The body of a page, as one of the named arrangements of design/frame.css (.pattern): the page says which and
// fills its areas; it writes no columns, no widths and no breakpoint of its own.
//   single            main                 one column: what is read goes on a <Col> inside it
//   list-detail       list | main          one of the two under wide (the list, or main once an item is `open`)
//   detail-side       main | side          the side beside main from mid (under it the page offers it as a Sheet)
//   list-detail-side  list | main | side   both: the side from mid, the list beside them from wide
//   dashboard         main                 cards in equal tracks, as many as fit; it scrolls
// Which areas stand is asked of the stage (700 / 1100 / 1700) by container query: nothing is measured, and each area
// is in the page once. `Panes` is the older component of the same idea (it has a fourth, context pane at ultra).
import type { ReactNode } from 'react'

export type PatternName = 'single' | 'list-detail' | 'detail-side' | 'list-detail-side' | 'dashboard'

export function Pattern({
  is,
  list,
  side,
  open,
  children,
  className = '',
}: {
  /** which arrangement */
  is: PatternName
  /** the list area (list-detail, list-detail-side) */
  list?: ReactNode
  /** the side area (detail-side, list-detail-side) */
  side?: ReactNode
  /** an item is open: under wide, the main area stands in the list's place */
  open?: boolean
  /** the main area */
  children: ReactNode
  className?: string
}) {
  const lists = is === 'list-detail' || is === 'list-detail-side'
  const sides = is === 'detail-side' || is === 'list-detail-side'
  return (
    <div className="stage flex flex-1">
      <div data-pattern={is} data-open={open || !lists ? '' : undefined} className={`pattern ${className}`}>
        {lists && (
          <div data-area="list" className="pattern-area">
            {list}
          </div>
        )}
        {/* the chat box's stage (dock/place.ts), as in Panes: the main area, and the side with it */}
        <div data-area="main" data-dock-stage="" className="pattern-area">
          {children}
        </div>
        {sides && (
          <aside data-area="side" data-dock-with="" className="pattern-area">
            {side}
          </aside>
        )}
      </div>
    </div>
  )
}
