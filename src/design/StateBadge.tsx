// How a thing stands, in one word on a pill; what happened, on hover or focus. A row keeps its place and its words
// whatever happens to it (a step that failed is the same row with "failed" on it), and the detail (why it failed, what
// was published, when) is an overlay over the page, never lines pushed in under the row.
import { useState, type ReactNode } from 'react'

const TONE = { ok: 'bg-ok/10 text-ok-text', fail: 'bg-fail/10 text-fail-text', run: 'bg-run/15 text-run-text', wait: 'bg-wait/10 text-wait-text', idle: 'bg-fill text-fg-3' }
export type StatusTone = keyof typeof TONE

export function StateBadge({ tone, label, children, className = '' }: { tone: StatusTone; label: ReactNode; children?: ReactNode; className?: string }) {
  // fixed, placed from the pill: the panel it sits in scrolls and would cut an absolute overlay off
  const [at, setAt] = useState<{ right: number; top?: number; bottom?: number }>()
  const show = (e: { currentTarget: HTMLElement }) => {
    if (!children) return
    const r = e.currentTarget.getBoundingClientRect(), right = Math.max(8, innerWidth - r.right)
    setAt(r.bottom > innerHeight - 200 ? { right, bottom: innerHeight - r.top + 4 } : { right, top: r.bottom + 4 })
  }
  return (
    <span tabIndex={children ? 0 : undefined} onMouseEnter={show} onFocus={show} onMouseLeave={() => setAt(undefined)} onBlur={() => setAt(undefined)} onClick={(e) => e.stopPropagation()}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-micro font-medium tabular-nums outline-none ${TONE[tone]} ${children ? 'cursor-default focus-visible:ring-1 focus-visible:ring-line-strong' : ''} ${className}`}>
      {label}
      {at && <span role="tooltip" style={at} className="fixed z-50 w-80 max-w-[80vw] whitespace-pre-wrap break-words rounded-ctl bg-surface-2/95 p-2.5 text-left text-meta font-normal leading-snug text-fg-1 shadow-e3 ring-1 ring-line backdrop-blur animate-[detail-in_200ms_var(--ease-snappy)]">{children}</span>}
    </span>
  )
}
