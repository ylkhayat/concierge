// A place with nothing in it, said: what would be here, and the one thing to do about it if there is one. It is an
// answer ("No pull requests wait on you"), so it never shows while the answer is still being read: that is a
// Skeleton. It holds the place it stands in (give it the height the content would have, `className="min-h-40"`), so
// the first thing that arrives doesn't push the page. `quiet`: one line, for a section of a list that is empty.
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function Empty({
  icon: Icon,
  title,
  hint,
  action,
  quiet,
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
  className?: string
}) {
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
