// A page of the new design: a header of one height (PageHead), an optional bar under it (tabs, a toolbar), and a body
// that fills the rest. It is also the `stage`: the box whose width picks the arrangement, so everything inside asks
// it (`@wide/stage:`, `@container stage (min-width: 1100px)`) and never the window. One scroll region per page: the
// body does not scroll; a pane inside it does (`Pane scroll`, or `.pane-scroll`).
import type { ReactNode } from 'react'
import './kit.css'

export function Page({
  head,
  bar,
  children,
  label,
  className = '',
}: {
  /** the page's header: a <PageHead> */
  head?: ReactNode
  /** the bar under it: a <Bar> (tabs at the left, the status or a filter at the right) */
  bar?: ReactNode
  children: ReactNode
  /** the page's name for a screen reader, when its header does not say it */
  label?: string
  className?: string
}) {
  return (
    <section aria-label={label} className={`page ${className}`}>
      {head}
      {bar}
      <div className="page-body">{children}</div>
    </section>
  )
}

/** The bar under a header, or over a list: 40px, a hairline under it. What is given as `end` sits at the right. */
export const Bar = ({
  children,
  end,
  className = '',
}: {
  children?: ReactNode
  end?: ReactNode
  className?: string
}) => (
  <div className={`bar ${className}`}>
    {children}
    {end !== undefined && <div className="bar-end">{end}</div>}
  </div>
)
export const Toolbar = Bar

/** A column for what is read or filled in: capped at 720px and centred in its pane. `dock`: the chat box's own width
 *  instead, for what must share its edges (a lane over it, a card, the transcript). */
export const Col = ({
  children,
  dock,
  className = '',
}: {
  children: ReactNode
  dock?: boolean
  className?: string
}) => <div className={`${dock ? 'dock-col' : 'col'} ${className}`}>{children}</div>
