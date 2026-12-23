// Split: two parts. One under the other while the box it is in is narrow, side by side from `at` (mid 700, wide
// 1100, ultra 1700 of that box; not said: always side by side). Both take half, or `side` names the one that keeps
// a width of tokens.css (`width`: side 320, list 360, context 352) while the other takes the rest. It has exactly
// two children, in reading order; the box asked is the nearest container (a page's stage, a pane, `@container`).
import { attrs, type At, type LayoutProps } from './gap.ts'
import './layout.css'

export function Split({
  as: As = 'div',
  gap = 4,
  align,
  justify,
  side,
  width = 'side',
  at,
  className = '',
  children,
  ...rest
}: LayoutProps & {
  /** the part that keeps its width: the first (`start`) or the last (`end`). Not said: two halves */
  side?: 'start' | 'end'
  width?: 'side' | 'list' | 'context'
  at?: At
}) {
  return (
    <As
      {...rest}
      {...attrs({ gap, align, justify })}
      data-side={side}
      data-width={side && width !== 'side' ? width : undefined}
      data-at={at}
      className={`l-split ${className}`}
    >
      {children}
    </As>
  )
}
