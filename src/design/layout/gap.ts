// What every layout part takes: a gap from the scale of tokens.css (--s-05 … --s-8: 2, 4, 6, 8, 12, 16, 24, 32; 0.5 and 1.5 are the small steps, as p-0.5 and p-1.5 are), by its
// step, never a number; how its children line up across it; how they are spread along it. The names are the ones
// Radix Themes (Flex, Grid) and Primer (Stack) use, so they read the same to who knows either.
import type { ElementType, ReactNode } from 'react'

export type Gap = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 6 | 8
export type Align = 'start' | 'center' | 'end' | 'baseline' | 'stretch'
export type Justify = 'start' | 'center' | 'end' | 'between'
/** a width of the box the part is in (tokens.css --container-*: 700, 1100, 1700) */
export type At = 'mid' | 'wide' | 'ultra'

export type LayoutProps = {
  /** the element drawn: a section, a ul, a header (a div when not said) */
  as?: ElementType
  gap?: Gap
  align?: Align
  justify?: Justify
  /** what the part itself is or does (a surface, `flex-1`, `h-full`): never a gap, a margin or a position */
  className?: string
  children?: ReactNode
} & { [k: `data-${string}` | `aria-${string}`]: string | boolean | undefined } & { role?: string; id?: string }

/** the attributes the stylesheet reads (layout.css) */
export const attrs = ({ gap, align, justify }: Pick<LayoutProps, 'gap' | 'align' | 'justify'>) => ({
  'data-gap': gap || undefined,
  'data-align': align,
  'data-justify': justify,
})
