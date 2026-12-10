// How a thing stands, in one word on a pill; what happened, on hover or focus. A row keeps its place and its words
// whatever happens to it (a step that failed is the same row with "failed" on it), and the detail (why it failed, what
// was published, when) is an overlay over the page, never lines pushed in under the row.
// The overlay is laid out, not dumped: a heading that says what and when, then one line per thing that happened, the
// files and commands in them set apart, and identical lines said once.
import { useState, type ReactNode } from 'react'
import { detailLines } from './detail.ts'

const TONE = { ok: 'bg-ok/10 text-ok-text', fail: 'bg-fail/10 text-fail-text', run: 'bg-run/15 text-run-text', wait: 'bg-wait/10 text-wait-text', idle: 'bg-fill text-fg-3' }
const DOT = { ok: 'bg-ok', fail: 'bg-fail', run: 'bg-run', wait: 'bg-wait', idle: 'bg-fg-4' }
export type StatusTone = keyof typeof TONE

export function StateBadge({ tone, label, title, at, detail, hint, className = '' }: {
  tone: StatusTone; label: ReactNode
  title?: string; at?: string // the overlay's heading: what happened, and when (already worded: "05:46 PM", "3m ago")
  detail?: string // what it said, raw: shown as lines (detailLines)
  hint?: string // one closing line: what to do about it, or where it shows next
  className?: string
}) {
  // fixed, placed from the pill: the panel it sits in scrolls and would cut an absolute overlay off
  const [pos, setPos] = useState<{ right: number; top?: number; bottom?: number }>()
  const has = !!(title || detail || hint)
  const show = (e: { currentTarget: HTMLElement }) => {
    if (!has) return
    const r = e.currentTarget.getBoundingClientRect(), right = Math.max(8, innerWidth - r.right)
    setPos(r.bottom > innerHeight - 260 ? { right, bottom: innerHeight - r.top + 6 } : { right, top: r.bottom + 6 })
  }
  const lines = detail ? detailLines(detail) : []
  return (
    <span tabIndex={has ? 0 : undefined} onMouseEnter={show} onFocus={show} onMouseLeave={() => setPos(undefined)} onBlur={() => setPos(undefined)} onClick={(e) => e.stopPropagation()}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-micro font-medium tabular-nums outline-none ${TONE[tone]} ${has ? 'cursor-default focus-visible:ring-1 focus-visible:ring-line-strong' : ''} ${className}`}>
      {label}
      {pos && (
        <span role="tooltip" style={pos} className="fixed z-50 block w-80 max-w-[80vw] overflow-hidden rounded-ctl bg-surface-2/95 text-left font-normal shadow-e3 ring-1 ring-line backdrop-blur animate-[detail-in_200ms_var(--ease-snappy)]">
          <span className="flex items-center gap-2 border-b border-line px-3 py-2">
            <span className={`size-1.5 shrink-0 rounded-full ${DOT[tone]}`} />
            <span className="min-w-0 flex-1 truncate text-meta font-medium text-fg-1">{title ?? label}</span>
            {at && <span className="shrink-0 font-mono text-micro text-fg-4">{at}</span>}
          </span>
          {lines.length > 0 && (
            <span className="block space-y-2 px-3 py-2.5">
              {lines.map((l, i) => (
                <span key={i} className="block">
                  {l.say && <span className="block break-words text-meta leading-snug text-fg-2">{l.say}</span>}
                  {l.files.length > 0 && <span className="mt-1 flex flex-col gap-0.5">{l.files.slice(0, 4).map((f) => <span key={f} className="truncate rounded bg-fill px-1.5 py-0.5 font-mono text-micro text-fg-2" title={f}>{f}</span>)}
                    {l.files.length > 4 && <span className="text-micro text-fg-4">+{l.files.length - 4} more</span>}</span>}
                </span>
              ))}
            </span>
          )}
          {hint && <span className="block border-t border-line px-3 py-2 text-micro leading-snug text-fg-3">{hint}</span>}
        </span>
      )}
    </span>
  )
}
