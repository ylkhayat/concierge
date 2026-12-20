// How the work stands, said ONCE per page: a dot and one to four words on a chip, then one sentence in quiet text
// that is cut with an ellipsis when the room runs out. It goes in the page's header (PageHead `status`) or at the
// right of its bar, never both, and nothing else on the page repeats it.
import type { ReactNode } from 'react'
import { Chip } from '../../design/Chip.tsx'
import type { Tone } from '../../design/tone.ts'

export type Status = {
  tone: Tone
  /** one to four words: "Waiting on you", "Running", "Ready to merge" */
  label: string
  /** work is going on now: the dot breathes */
  live?: boolean
  /** one sentence: what it waits for, what it is doing */
  sentence?: ReactNode
}

export const StatusLine = ({ tone, label, live, sentence, className = '' }: Status & { className?: string }) => (
  <span className={`flex min-w-0 items-center gap-2 ${className}`}>
    <Chip dot={tone} live={live}>
      {label}
    </Chip>
    {sentence !== undefined && <span className="min-w-0 truncate text-small text-fg-3">{sentence}</span>}
  </span>
)
