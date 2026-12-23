// A short fact or a choice on one line, in a box 24px tall (`size="md"`: 28, the height of a toolbar's controls): a
// model's name in the chat box, a filter that is on, a stage. `soft` sits on a quiet fill; `ghost` has no fill until
// pointed at. With `onClick` (or as a Menu's or a Pop's trigger) it is a button and may show a chevron; without, it
// only says. Colour is never the chip's: a state is a `dot` or an icon inside it (tone.ts).
// In a line that does not wrap (Cluster `wrap={false}`) a chip with long words gives way once the title beside it
// has none left to give: down to its icon and about three characters (layout/give.ts).
// (its recipe is in design/frame.css). The older `Chip` (components/Chip.tsx) is a status line that
// opens a popover; new code uses this one, with a Pop or a Menu when it opens something.
import { ChevronDown, type LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Button } from './Button.tsx'
import { Dot } from './Dot.tsx'
import { GIVES, GIVES_WORDS, isLong, wordsOf } from './layout/give.ts'
import type { Tone } from './tone.ts'

type Props = {
  children: ReactNode
  icon?: LucideIcon
  /** a state before the words, as a 6px dot of its tone */
  dot?: Tone
  /** work is going on: the dot breathes */
  live?: boolean
  size?: 'sm' | 'md'
  look?: 'soft' | 'ghost'
  /** it opens a list or a panel: a chevron after the words */
  opens?: boolean
  /** what it is, to a screen reader, when the words alone do not say ("Model: Sonnet") */
  label?: string
  /** a line on hover and focus, and its shortcut */
  tip?: ReactNode
  keys?: string
  className?: string
  ref?: Ref<HTMLButtonElement>
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'>

export function Chip({
  children,
  icon: Icon,
  dot,
  live,
  size = 'sm',
  look = 'soft',
  opens,
  label,
  tip,
  keys,
  className = '',
  ref,
  ...button
}: Props) {
  const long = isLong(wordsOf(children))
  const box = long ? `${GIVES} ${className}` : className
  const inside = (
    <>
      {dot && <Dot tone={dot} live={live} />}
      {Icon && <Icon aria-hidden />}
      <span className={`chip-text ${long ? GIVES_WORDS : ''}`}>{children}</span>
      {opens && <ChevronDown aria-hidden className="text-fg-4" />}
    </>
  )
  const acts = button.onClick !== undefined || button.popoverTarget !== undefined || opens
  if (!acts)
    return (
      <span data-size={size} data-look={look} aria-label={label} className={`chip ${box}`}>
        {inside}
      </span>
    )
  return (
    <Button
      {...button}
      ref={ref}
      variant="chip"
      data-size={size}
      data-look={look}
      aria-label={label}
      tip={tip}
      keys={keys}
      className={box}
    >
      {inside}
    </Button>
  )
}
