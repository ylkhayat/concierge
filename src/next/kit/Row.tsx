// A row of a list: one line, one height (36px; `size="sm"` 32, `size="2"` 52 with a second line),
// and slots that keep their width whether or not they hold anything, so no row ever starts or ends at a different x
// than its neighbours and late data lands in a place that is already there.
//   lead     16px: a status dot, a kind icon, a checkbox
//   title    takes the room, cut with an ellipsis; `hint` follows it on the line, quieter, and gives way first
//   slots    fixed widths at the right: an id, a count, an age (tabular figures)
//   actions  the row's own controls: shown on hover, on focus and on touch (they keep their place: `reveal`)
// The open row (`current`) is a neutral fill, no ring. The whole row is the target.
import type { ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import './kit.css'

export type RowSlot = { /** px */ w: number; node?: ReactNode; align?: 'start' | 'end'; key?: string }

export function ListRow({
  lead,
  title,
  hint,
  sub,
  slots = [],
  actions,
  shown,
  size = 'md',
  current,
  onClick,
  href,
  label,
  className = '',
  ...data
}: {
  lead?: ReactNode
  title: ReactNode
  /** a quieter phrase after the title, on its line */
  hint?: ReactNode
  /** the second line (give `size="2"`) */
  sub?: ReactNode
  slots?: RowSlot[]
  actions?: ReactNode
  /** the actions are the row's point (the one thing to do with it): in sight, not only when pointed at */
  shown?: boolean
  size?: 'sm' | 'md' | '2'
  current?: boolean
  onClick?: () => void
  href?: string
  /** the row's name for a screen reader, when the title is not plain text */
  label?: string
  className?: string
} & { [k: `data-${string}`]: string | undefined }) {
  const inside = (
    <>
      <span className="row-lead">{lead}</span>
      {sub === undefined ? (
        <>
          <span className="row-title">{title}</span>
          {hint !== undefined && <span className="row-slot min-w-0 shrink">{hint}</span>}
        </>
      ) : (
        <span className="min-w-0 flex-1">
          <span className="row-title block">{title}</span>
          <span className="row-sub">{sub}</span>
        </span>
      )}
      {slots.map((s, i) => (
        <span key={s.key ?? i} data-align={s.align ?? 'end'} className="row-slot" style={{ width: s.w }}>
          {s.node}
        </span>
      ))}
    </>
  )
  const acts = actions !== undefined && (
    <span className={`${shown ? '' : 'reveal '}flex shrink-0 items-center gap-0.5`}>{actions}</span>
  )
  const cur = current ? 'true' : undefined
  if (!onClick && !href)
    return (
      <div {...data} data-size={size} aria-current={cur} className={`row reveal-host ${className}`}>
        {inside}
        {acts}
      </div>
    )
  return (
    <div {...data} data-size={size} data-hit aria-current={cur} className={`row reveal-host ${className}`}>
      {href ? (
        <a href={href} aria-label={label} data-nav onClick={onClick} className="row-hit">
          {inside}
        </a>
      ) : (
        <Button variant="hit" aria-label={label} data-nav onClick={onClick}>
          {inside}
        </Button>
      )}
      {acts}
    </div>
  )
}

/** The name over a group of rows: one casing, its count after it, an optional control at the right. */
export const SectionLabel = ({
  children,
  count,
  end,
  className = '',
}: {
  children: ReactNode
  count?: number
  end?: ReactNode
  className?: string
}) => (
  <h3 className={`section-label ${className}`}>
    <span className="min-w-0 truncate">{children}</span>
    {count !== undefined && <span className="count">{count}</span>}
    {end !== undefined && <span className="ml-auto flex shrink-0 items-center gap-1">{end}</span>}
  </h3>
)

/** Names and their values, in a context pane: wrap <Property> rows in this. */
export const Properties = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <dl className={className}>{children}</dl>
)
/** One name and its value: 32px, the names one column wide. */
export const Property = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="prop">
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
)
