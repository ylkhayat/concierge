// A row of a list: one line, one height (36px; `size="sm"` 32, `size="2"` 52 with a second line),
// and slots that keep their width whether or not they hold anything, so no row ever starts or ends at a different x
// than its neighbours and late data lands in a place that is already there.
//   lead     16px: a status dot, a kind icon, a checkbox
//   title    takes the room, cut with an ellipsis; `hint` follows it on the line, quieter, and gives way first
//   slots    fixed widths at the right: an id, a count, an age (tabular figures)
//   actions  the row's own controls: shown on hover, on focus and on touch (they keep their place: `reveal`)
// The open row (`current`) is a neutral fill, no ring. The whole row is the target.
import type { MouseEvent, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Beside, type CountOf } from '../../design/Count.tsx'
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

/** The heading of a group of rows that folds: its name, how many are under it, and while it is folded what comes of it
 *  next (`hint`). Unfolded it stays at the top of the list while its rows pass under it. */
export const GroupHead = ({
  children,
  count,
  hint,
  open,
  onToggle,
}: {
  children: string
  count?: CountOf
  hint?: string
  open: boolean
  onToggle: () => void
}) => (
  <h2 className="wgroup" data-open={open ? '' : undefined}>
    <Button
      variant="row"
      data-size={open ? 'sm' : undefined}
      aria-expanded={open}
      onClick={onToggle}
      className="wgroup-hit"
    >
      <ChevronRight aria-hidden className="wgroup-mark" />
      <span className="shrink-0">{children}</span>
      {count !== undefined && <Beside of={count} className="count" />}
      {!open && hint && <span className="wgroup-hint">{hint}</span>}
    </Button>
  </h2>
)

/**
 * A piece of work in a list: the mark of its state, which it is, its title, the state's word, and the one thing to do
 * with it. Its list (`work-rows`, kit.css) is measured, never the window, and lays every row of it in one of three ways:
 *   from 900px   one line, in columns
 *   from 560px   the title over the state, the action at the right of both
 *   under it     the title has the line, and the action stands beside the state
 * The title is the last thing to be cut: `from` gives way before it. A failure (`fail`) takes a line of its own and is
 * never cut. The row you are on (`current`) is a fill, as a row under the pointer is; no edge ever says anything.
 * The whole row is a link; its buttons lie over it, beside its words.
 */
export function WorkRow({
  lead,
  id,
  name,
  from,
  word,
  age,
  fail,
  act,
  keys,
  more,
  menu,
  current,
  open,
  quiet,
  dim,
  picked,
  className = '',
  link,
}: {
  lead: ReactNode
  /** which one it is: #107, AC-12 (none: its title starts there) */
  id?: ReactNode
  name: string
  /** where it is from and what is worth knowing first: "app · 2 fixes · 3 replies" */
  from?: ReactNode
  /** the state's word, in its colour */
  word?: ReactNode
  age?: string
  /** why the last press did not go through */
  fail?: string
  /** its one action, a button */
  act?: ReactNode
  /** the key that presses it, shown beside it on the row you are on; every row keeps its place */
  keys?: ReactNode
  /** the quieter ones (set aside, snooze): seen on the row you are on and under the pointer */
  more?: ReactNode
  /** the same ones behind one button, always in sight: where the list is too narrow to show them apart */
  menu?: ReactNode
  current?: boolean
  /** its page is open beside the list */
  open?: boolean
  quiet?: boolean
  dim?: boolean
  picked?: boolean
  className?: string
  link: {
    href?: string
    onClick?: (e: MouseEvent) => void
    role?: string
    'aria-checked'?: boolean
    'aria-disabled'?: boolean
  } & { [k: `data-${string}`]: string | undefined }
}) {
  return (
    <div
      data-current={current || open ? '' : undefined}
      data-quiet={quiet ? '' : undefined}
      data-dim={dim ? '' : undefined}
      data-picked={picked ? '' : undefined}
      className={`wrow ${className}`}
    >
      <a {...link} aria-current={open ? 'true' : undefined} className="wrow-link">
        <span aria-hidden className="wrow-lead">
          {lead}
        </span>
        <span className="wrow-title">
          {id && <span className="wrow-id">{id}</span>}
          <b>{name}</b>
          {from && (
            <span aria-hidden className="wrow-from">
              {from}
            </span>
          )}
        </span>
        <span className="wrow-meta">
          {word && <span className="wrow-word">{word}</span>}
          {age && <span className="wrow-age">{age}</span>}
          {from && <span className="wrow-from">{from}</span>}
          {fail && (
            <span role="alert" className="wrow-fail">
              {fail}
            </span>
          )}
        </span>
      </a>
      {more && <span className="wrow-more">{more}</span>}
      {menu && <span className="wrow-menu">{menu}</span>}
      {(act || keys) && (
        <span className="wrow-act">
          {keys && (
            <span aria-hidden className="wrow-keys">
              {keys}
            </span>
          )}
          {act}
        </span>
      )}
    </div>
  )
}

/** A line where a row was, at the row's height: what became of it, and the way back. (The two empty parts under it take
 *  the room a row's title and state do, so the line is as tall as the rows are in this list.) */
export const GoneRow = ({ icon, children, act }: { icon: ReactNode; children: string; act?: ReactNode }) => (
  <div className="wrow-gone">
    <span aria-hidden className="wrow-strut">
      <i />
      <i />
    </span>
    <span aria-hidden className="wrow-lead">
      {icon}
    </span>
    <span role="status" className="wrow-said">
      {children}
    </span>
    {act && <span className="wrow-back">{act}</span>}
  </div>
)

/** The name over a group of rows: one casing, its count after it, an optional control at the right. */
export const SectionLabel = ({
  children,
  count,
  end,
  className = '',
}: {
  children: ReactNode
  count?: CountOf
  end?: ReactNode
  className?: string
}) => (
  <h3 className={`section-label ${className}`}>
    <span className="min-w-0 truncate">{children}</span>
    {count !== undefined && <Beside of={count} className="count" />}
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
