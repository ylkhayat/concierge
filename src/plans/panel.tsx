// The planner's panels, built one way (the new design): each part named in a quiet label, with what belongs to the
// label (a count, a refresh) at the line's end, and set off from the part above by one line; inside, one line per
// thing, its name at the line's start and its value or control at the line's end. No cards in cards, no coloured
// outlines.
import type { ReactNode } from 'react'

/** A part of a panel: its label (and what goes with it, at the end), then what it holds. */
export function Part({
  name,
  aside,
  first,
  pad = 'px-4',
  children,
}: {
  name: ReactNode
  aside?: ReactNode // at the end of the label's line: a count, a refresh, a link
  first?: boolean // the panel's first part has no line above it
  pad?: string
  children: ReactNode
}) {
  return (
    <section className={`${pad} pb-3.5 pt-3 ${first ? '' : 'border-t border-line'}`}>
      <div className="mb-2 flex min-h-5 items-center justify-between gap-3">
        <p className="label min-w-0 truncate text-fg-4">{name}</p>
        {aside && <div className="flex shrink-0 items-center gap-1.5 text-meta text-fg-3">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** One line of a panel: its name (and a quiet hint) at the start, its value or control at the end. */
export function Row({
  label,
  hint,
  lead,
  children,
  under,
}: {
  label: ReactNode
  hint?: ReactNode
  lead?: ReactNode // an icon or a dot before the name
  children?: ReactNode // the value or the control, at the line's end
  under?: ReactNode // a second line under the name (where it comes from, why)
}) {
  return (
    <div className="py-0.5 text-small">
      <div className="flex min-h-8 w-full items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-fg-2">
          {lead}
          <span className="min-w-0 truncate">{label}</span>
          {hint && <span className="shrink-0 text-meta text-fg-4">{hint}</span>}
        </span>
        {children !== undefined && <span className="flex shrink-0 items-center gap-1.5">{children}</span>}
      </div>
      {under && <div className={`text-meta text-fg-3 ${lead ? 'pl-5.5' : ''}`}>{under}</div>}
    </div>
  )
}

/** A number worth reading first: large, with what it is under it. */
export function Stat({
  value,
  what,
  at = 'start',
}: {
  value: ReactNode
  what: ReactNode
  at?: 'start' | 'center' | 'end'
}) {
  const align = at === 'start' ? 'items-start' : at === 'center' ? 'items-center text-center' : 'items-end text-right'
  return (
    <div className={`flex min-w-0 flex-col ${align}`}>
      <b className="text-title font-semibold tabular-nums tracking-tight text-fg-1">{value}</b>
      <span className="text-meta text-fg-3">{what}</span>
    </div>
  )
}
