import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useId, type CSSProperties, type ReactNode } from 'react'
import { toneOf, type Tone } from '../design/tone.ts'

// by what it means (design/tone.ts). Metadata that opens reads as text, a surface only on hover; a state that needs
// a look (it waits on you, it failed) has a wash and its icon in the tone
const LOOK: Record<Exclude<Tone, 'accent'>, string> = {
  idle: 'text-fg-3 hov hover:text-fg-1',
  run: 'text-run-text hover:bg-run/10',
  ok: 'text-ok-text hover:bg-ok/10',
  wait: 'bg-wait/10 text-fg-1 hover:bg-wait/15 [&>svg:first-child]:text-wait-text',
  publish: 'bg-publish/10 text-fg-1 hover:bg-publish/15 [&>svg:first-child]:text-publish-text',
  fail: 'bg-fail/10 text-fg-1 hover:bg-fail/15 [&>svg:first-child]:text-fail-text',
}
type ChipTone = keyof typeof LOOK | 'zinc' | 'emerald' | 'amber' | 'rose' // the colour names are the older spelling of idle, ok, wait, fail

/**
 * One line of status that opens its details on click. Native popover + CSS anchor positioning:
 * click outside or Esc closes it, and it renders in the top layer so nothing clips it.
 */
export function Chip({
  icon: Icon,
  label,
  tone = 'zinc',
  pulse,
  children,
}: {
  icon: LucideIcon
  label: ReactNode
  tone?: ChipTone
  pulse?: boolean
  children: ReactNode
}) {
  const id = 'chip' + useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <>
      <button
        popoverTarget={id}
        style={{ anchorName: `--${id}` } as CSSProperties}
        className={`group/chip inline-flex items-center gap-1.5 rounded-chip px-1.5 py-0.5 text-small transition-colors duration-150 ${LOOK[toneOf(tone) as keyof typeof LOOK]}`}
      >
        <Icon className={`size-3.5 shrink-0 ${pulse ? 'animate-pulse' : ''}`} />
        <span className="tabular-nums">{label}</span>
        <ChevronDown
          aria-hidden
          className="size-3 opacity-0 transition-opacity group-hover/chip:opacity-60 group-focus-visible/chip:opacity-60 group-aria-expanded/chip:opacity-60"
        />
      </button>
      <div
        id={id}
        popover="auto"
        style={
          {
            positionAnchor: `--${id}`,
            positionArea: 'bottom span-right',
            positionTryFallbacks: 'flip-inline, flip-block',
            inset: 'auto',
          } as CSSProperties
        }
        className="m-0 mt-1.5 w-80 rounded-card border-0 bg-surface-2 p-4 text-fg-2 shadow-e2 "
      >
        {children}
      </div>
    </>
  )
}
