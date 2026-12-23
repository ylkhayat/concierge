// How a thing stands, in a word or two on a pill: "Ready for you", "failed", "3 open". The one badge: its colour comes
// from what it means (tone.ts), never from a colour's name. `soft` has a wash (it asks for the eye: waiting on you,
// failed); `plain` is words and an icon only (most states of most rows, so a list isn't a wall of pills). Two sizes,
// each a fixed height, so a badge that changes its word never changes its row; never wider than the box it is in.
// In a line that does not wrap (Cluster `wrap={false}`) a badge with long words gives way once the title beside it
// has none left to give: down to its icon and about three characters (layout/give.ts).
// A Badge only says; one that opens something is a Chip (components/Chip.tsx), one that explains itself on hover or
// focus is a StateBadge.
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { GIVES, GIVES_WORDS, isLong } from './layout/give.ts'
import { Spinner } from './Spinner.tsx'
import { TONE, toneOf, type AnyTone } from './tone.ts'

const SIZE = { micro: 'h-4 px-1.5 text-micro', meta: 'h-5 px-1.5 text-meta' }

export function Badge({
  tone = 'idle',
  form = 'soft',
  size = 'meta',
  icon: Icon,
  dot,
  busy,
  children,
  className = '',
  ...rest
}: {
  tone?: AnyTone
  form?: 'soft' | 'plain'
  size?: keyof typeof SIZE
  icon?: LucideIcon
  /** a dot of the tone before the words */
  dot?: boolean
  /** work is going on: the spinner in the icon's place */
  busy?: boolean
  children?: ReactNode
  className?: string
} & Omit<React.HTMLAttributes<HTMLSpanElement>, 'children' | 'className'>) {
  const t = TONE[toneOf(tone)]
  const long = typeof children === 'string' && isLong(children)
  return (
    <span
      {...rest}
      className={`inline-flex max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-medium tabular-nums transition-colors duration-150 ${SIZE[size]} ${form === 'soft' ? t.soft : `${t.text} px-0`} ${long ? GIVES : ''} ${className}`}
    >
      {busy ? (
        <Spinner size="xs" />
      ) : Icon ? (
        <Icon aria-hidden className="size-3 shrink-0" />
      ) : dot ? (
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${t.dot}`} />
      ) : null}
      {/* plain words are cut with an ellipsis when the badge has no more room (a node is its caller's to cut) */}
      {typeof children === 'string' ? (
        <span className={`min-w-0 truncate ${long ? GIVES_WORDS : ''}`}>{children}</span>
      ) : (
        children
      )}
    </span>
  )
}
