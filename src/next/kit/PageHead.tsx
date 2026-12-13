// The one heading of every view in the new design: the title at the inbox's size, baseline and inset, an optional
// one-line subtitle, and at the right at most ONE primary button and one "more" menu. A fixed height (h-14, the
// inbox's), one line, nothing wraps: the page below starts at the same y on every view.
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import { Menu, type MenuItem } from '../../design/Menu.tsx'

/** The widest measure of a view's content with no list column (Agents, Standup); the heading and the content inside it both start 20px in. */
export const PAGE = 'w-full max-w-7xl'

export function PageHead({ title, sub, primary, more, moreLabel = 'More', className = '' }: {
  title: string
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
      <h1 className="shrink-0 text-title font-semibold text-fg-1">{title}</h1>
      {sub !== undefined && <p className="min-w-0 flex-1 truncate text-small text-fg-3">{sub}</p>}
      {sub === undefined && <span className="flex-1" />}
      {primary}
      {more && more.length > 0 && <Menu variant="ghost" icon={Ellipsis} label={moreLabel} items={more} side="bottom" align="end" />}
    </header>
  )
}
