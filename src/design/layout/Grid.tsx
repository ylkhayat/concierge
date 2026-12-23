// Grid: equal tracks. Not told how many, it holds as many as fit at a least width of tokens.css (`min`: side 320,
// list 360, col 720) and the rest move to the next line: no box is asked anything. `cols` gives a count instead,
// and `mid` / `wide` / `ultra` another from that width of the box it is in. `rows`: each child is a card of that
// many rows (its own children), and the rows line up across the cards of a line (subgrid): a heading of two lines
// in one card moves the bodies of all of them, so they still start together.
import { attrs, type LayoutProps } from './gap.ts'
import './layout.css'

type Count = 1 | 2 | 3 | 4

export function Grid({
  as: As = 'div',
  gap = 4,
  align,
  justify,
  min = 'side',
  cols,
  mid,
  wide,
  ultra,
  rows,
  className = '',
  children,
  ...rest
}: LayoutProps & {
  min?: 'side' | 'list' | 'col'
  cols?: Count
  mid?: Count
  wide?: Count
  ultra?: Count
  rows?: 2 | 3 | 4
}) {
  const counted = cols ?? (mid || wide || ultra ? 1 : undefined)
  return (
    <As
      {...rest}
      {...attrs({ gap, align, justify })}
      data-min={counted || min === 'side' ? undefined : min}
      data-cols={counted}
      data-mid={mid}
      data-wide={wide}
      data-ultra={ultra}
      data-rows={rows}
      className={`l-grid ${className}`}
    >
      {children}
    </As>
  )
}
