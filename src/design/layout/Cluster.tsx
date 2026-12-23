// Cluster: its children in a row, centred on its line, going to a next line when the box is too narrow for them
// (chips, the actions of a card, a name and its facts). `wrap={false}`: one line, and what is in it gives way
// (a part that may be cut says `truncate`; the others `shrink-0`).
import { attrs, type LayoutProps } from './gap.ts'
import './layout.css'

export function Cluster({
  as: As = 'div',
  gap = 2,
  align,
  justify,
  wrap = true,
  className = '',
  children,
  ...rest
}: LayoutProps & { wrap?: boolean }) {
  return (
    <As
      {...rest}
      {...attrs({ gap, align, justify })}
      data-wrap={wrap ? undefined : 'no'}
      className={`l-cluster ${className}`}
    >
      {children}
    </As>
  )
}
