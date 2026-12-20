// A place with nothing in it, said: what would be here, and the one thing to do about it if there is one. It is an
// answer ("No pull requests wait on you"), so it never shows while the answer is still being read: that is a
// Skeleton. It holds the place it stands in (give it the height the content would have, `className="min-h-40"`), so
// the first thing that arrives doesn't push the page. `quiet`: one line, for a section of a list that is empty.
//
// The new design draws it from one recipe (`.state`, `.state-line` in frame.css): no tile behind the icon, one line and
// at most one action; `align="start"` for a reading pane (left edge of the pane's text). `ErrorState` is the same
// shape for a read that failed: what failed in a sentence, and Retry. `EmptyState` is `Empty` under the name the
// overhaul's documents use.
import { CircleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button.tsx'
import { nextOn } from './Kbd.tsx'

export function Empty({
  icon: Icon,
  title,
  hint,
  action,
  quiet,
  align = 'center',
  className = '',
}: {
  icon?: LucideIcon
  /** what is not here, as a sentence without a full stop: "Nothing is running" */
  title: string
  /** one line: why, or what brings something here */
  hint?: ReactNode
  /** the one thing to do: a Button */
  action?: ReactNode
  quiet?: boolean
  /** new design: `start` sets it at the pane's left edge (a reading pane), not in its middle */
  align?: 'center' | 'start'
  className?: string
}) {
  if (nextOn())
    return quiet ? (
      <p className={`state-line ${className}`}>
        {Icon && <Icon aria-hidden />}
        <span>{title}</span>
        {action}
      </p>
    ) : (
      <div data-align={align} className={`state ${className}`}>
        {Icon && <Icon aria-hidden />}
        <p className="state-title">{title}</p>
        {hint && <p className="state-hint">{hint}</p>}
        {action && <div className="state-act">{action}</div>}
      </div>
    )
  if (quiet)
    return (
      <p className={`flex min-h-7 items-center gap-1.5 px-2.5 text-small text-fg-4 ${className}`}>
        {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
        {title}
      </p>
    )
  return (
    <div className={`flex flex-col items-center justify-center gap-1 px-6 py-8 text-center ${className}`}>
      {Icon && (
        <span className="mb-2 grid size-9 place-items-center rounded-ctl bg-fill text-fg-3">
          <Icon aria-hidden className="size-4" />
        </span>
      )}
      <p className="text-body font-medium text-fg-1">{title}</p>
      {hint && <p className="max-w-sm text-small text-fg-3">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export const EmptyState = Empty

const say = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : undefined)

/** A read that failed, in the place and at the size of what it was reading: what failed, why on one line when known,
 *  and the one way on (Retry). `quiet`: a row tall, for a section of a list. New design. */
export function ErrorState({
  title,
  error,
  retry,
  quiet,
  align = 'center',
  className = '',
}: {
  /** what could not be read, as a sentence without a full stop: "Couldn't load the activity" */
  title: string
  /** the reason, if there is one worth a line (an Error or its message) */
  error?: unknown
  retry?: () => void
  quiet?: boolean
  align?: 'center' | 'start'
  className?: string
}) {
  const again = retry && (
    <Button variant={quiet ? 'ghost' : 'quiet'} size="sm" onClick={retry}>
      Retry
    </Button>
  )
  return quiet ? (
    <p role="alert" data-tone="fail" className={`state-line ${className}`}>
      <CircleAlert aria-hidden />
      <span>{title}</span>
      {again}
    </p>
  ) : (
    <div role="alert" data-align={align} className={`state ${className}`}>
      <CircleAlert aria-hidden />
      <p className="state-title">{title}</p>
      {say(error) && <p className="state-hint">{say(error)}</p>}
      {again && <div className="state-act">{again}</div>}
    </div>
  )
}
