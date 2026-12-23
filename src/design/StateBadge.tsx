// How a thing stands, in one word on a pill; what happened, on hover or focus. A row keeps its place and its words
// whatever happens to it (a step that failed is the same row with "failed" on it), and the detail (why it failed, what
// was published, when) is an overlay over the page, never lines pushed in under the row.
// The overlay is laid out, not dumped: a heading that says what and when, then one line per thing that happened, the
// files and commands in them set apart, and identical lines said once. In the heading the title keeps its room: a
// long `at` has at most half of the line and is cut with an ellipsis.
// The pill is the kit's Badge and the overlay its HoverCard (Tip.tsx): in the top layer, so no panel that scrolls cuts it.
import type { ReactNode } from 'react'
import { Badge } from './Badge.tsx'
import { detailLines } from './detail.ts'
import { HoverCard } from './Tip.tsx'
import { TONE, type Tone } from './tone.ts'

export type StatusTone = Exclude<Tone, 'accent'>

export function StateBadge({
  tone,
  label,
  title,
  at,
  detail,
  hint,
  className = '',
}: {
  tone: StatusTone
  label: ReactNode
  title?: string
  at?: string // the overlay's heading: what happened, and when (already worded: "05:46 PM", "3m ago")
  detail?: string // what it said, raw: shown as lines (detailLines)
  hint?: string // one closing line: what to do about it, or where it shows next
  className?: string
}) {
  const has = !!(title || detail || hint)
  // with a detail the box that takes the focus is the outer one: the caller's place for it (className) goes there
  const pill = (
    <Badge
      tone={tone}
      size="micro"
      className={has ? '' : className}
      onClick={has ? (e) => e.stopPropagation() : undefined}
    >
      {label}
    </Badge>
  )
  if (!has) return pill
  const lines = detail ? detailLines(detail) : []
  return (
    <HoverCard
      focusable
      align="end"
      className={`shrink-0 rounded-full ${className}`}
      card={
        <>
          <span className="flex items-center gap-2 border-b border-line px-3 py-2">
            <span className={`size-1.5 shrink-0 rounded-full ${TONE[tone].dot}`} />
            <span className="min-w-0 flex-1 truncate text-meta font-medium text-fg-1">{title ?? label}</span>
            {at && <span className="max-w-1/2 shrink-0 truncate font-mono text-micro text-fg-4">{at}</span>}
          </span>
          {lines.length > 0 && (
            <span className="block space-y-2 px-3 py-2.5">
              {lines.map((l, i) => (
                <span key={i} className="block">
                  {l.say && <span className="block break-words text-meta leading-snug text-fg-2">{l.say}</span>}
                  {l.files.length > 0 && (
                    <span className="mt-1 flex flex-col gap-0.5">
                      {l.files.slice(0, 4).map((f) => (
                        <span
                          key={f}
                          className="truncate rounded-chip bg-fill px-1.5 py-0.5 font-mono text-micro text-fg-2"
                          title={f}
                        >
                          {f}
                        </span>
                      ))}
                      {l.files.length > 4 && <span className="text-micro text-fg-4">+{l.files.length - 4} more</span>}
                    </span>
                  )}
                </span>
              ))}
            </span>
          )}
          {hint && (
            <span className="block break-words border-t border-line px-3 py-2 text-micro leading-snug text-fg-3">
              {hint}
            </span>
          )}
        </>
      }
    >
      {pill}
    </HoverCard>
  )
}
