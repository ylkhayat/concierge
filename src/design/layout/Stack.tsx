// Stack: its children one under the other, a step of the scale between them. The gap is the Stack's; what is put
// in it carries no margin of its own, so the same part stands in any Stack. `scroll`: the Stack is itself the
// scroller (its height is its parent's to cap: `max-h-*`, `flex-1 min-h-0`): what is taller than it scrolls, and its
// children keep their height (a column's parts shrink otherwise, and one that clips its own words is squashed).
import { attrs, type LayoutProps } from './gap.ts'
import './layout.css'

export function Stack({
  as: As = 'div',
  gap = 0,
  align,
  justify,
  scroll,
  className = '',
  children,
  ...rest
}: LayoutProps & { scroll?: boolean }) {
  return (
    <As
      {...rest}
      {...attrs({ gap, align, justify })}
      data-scroll={scroll ? '' : undefined}
      className={`l-stack ${className}`}
    >
      {children}
    </As>
  )
}
