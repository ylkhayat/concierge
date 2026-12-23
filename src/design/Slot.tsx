// Slot: the one way a part is on its way, empty, failed or there. It keeps one box for all four: every state lies
// in the same cell (layout/layout.css .slot), the ones not shown unseen but still taking their room, so the box is as
// tall as the tallest of them and nothing under it moves when the answer arrives. A list says how many rows it
// expects (`rows`, of ListRow's `size`): the placeholder is that many skeleton rows and the box never gets shorter
// than them. A part whose height its parent gives (a pane, a cell of a page's grid) says `fill`.
//
//   <Slot state={slotState(q, (d) => !d.items.length)} rows={6}
//         empty={<Empty quiet title="Nothing waits on you" />}
//         failed={<ErrorState quiet title="Couldn't read the list" retry={q.refetch} />}>
//     {rows}
//   </Slot>
//
// The page writes no `!data ? … : …` and no height: this replaces a skeleton sized by hand at each call.
import type { CSSProperties, ReactNode } from 'react'
import { SkeletonRows } from './Skeleton.tsx'
import './layout/layout.css'

export type SlotState = 'loading' | 'empty' | 'failed' | 'ready'

/** A read's state: failed only when there is nothing to show (a refresh that fails keeps what was read). */
export function slotState<T>(
  q: { data?: T; isError?: boolean; error?: unknown },
  empty?: (data: T) => boolean,
): SlotState {
  if (q.data === undefined || q.data === null) return q.isError || q.error ? 'failed' : 'loading'
  return empty?.(q.data) ? 'empty' : 'ready'
}

export function Slot({
  state,
  rows,
  size = 'md',
  label,
  loading,
  empty,
  failed,
  fill,
  hold = true,
  className = '',
  children,
}: {
  state: SlotState
  /** the rows the list is expected to have: the placeholder's rows, and the least height of the box */
  rows?: number
  /** the ListRow's size */
  size?: 'sm' | 'md' | '2'
  /** the placeholder has a section label's bar over its rows */
  label?: boolean
  /** the placeholder, when it is not rows: a <Skeleton>, a <SkeletonText>, the part's own shape */
  loading?: ReactNode
  /** nothing here: an <Empty> */
  empty?: ReactNode
  /** the read failed: an <ErrorState> */
  failed?: ReactNode
  /** the box's height is its parent's (a pane, a grid cell): take it, and let the states fill it */
  fill?: boolean
  /** `false`: only the state shown takes room (a part whose place is already held by what is around it) */
  hold?: boolean
  className?: string
  /** the part itself, when `state` is ready */
  children?: ReactNode
}) {
  const parts: [SlotState, ReactNode][] = [
    ['loading', loading ?? <SkeletonRows rows={rows ?? 3} size={size} label={label} />],
    ['empty', empty],
    ['failed', failed],
  ]
  return (
    <div
      data-state={state}
      data-size={size === 'md' ? undefined : size}
      data-fill={fill ? '' : undefined}
      aria-busy={state === 'loading' || undefined}
      style={rows && hold ? ({ '--slot-rows': rows } as CSSProperties) : undefined}
      className={`slot ${className}`}
    >
      {parts.map(([s, node]) =>
        s === state ? (
          <div key={s}>{node}</div>
        ) : hold && node != null ? (
          <div key={s} data-held="" aria-hidden inert>
            {node}
          </div>
        ) : null,
      )}
      {state === 'ready' && <div>{children}</div>}
    </div>
  )
}
