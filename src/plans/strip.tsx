// The companion pane's strip: ONE row of a fixed height at the top of the plan's picture, always there. It says what the planner
// is changing right now, else the draft waiting for you (its details; Apply is the page head's one primary), else that nothing
// is changing; at its end the decisions still open. Its states take turns in the same box (a row that appears and goes pushed the
// board down each time a reply began or ended), and what is in it is cut with an ellipsis, never wrapped.
import { CircleHelp, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import type { NowLine } from './dock.ts'

export const STRIP_H = 'h-9' // (a token of the pane: the row's height; the board under it starts at the same y in every state)

export function PaneStrip({
  now,
  draft,
  tbd,
  onTbd,
  onDiscard,
}: {
  now: NowLine
  /** the draft waiting, drawn by the scenario bar in this row (its details open from it) */
  draft?: ReactNode
  tbd?: Plan['tbd']
  onTbd: (id: string) => void
  onDiscard?: () => void
}) {
  const working = now.kind === 'working' || now.kind === 'creating'
  return (
    <div
      data-strip={now.kind}
      className={`relative z-10 flex ${STRIP_H} shrink-0 items-center gap-x-3 border-b border-line px-4 text-small`}
    >
      {draft && now.kind === 'draft' ? (
        <>
          {draft}
          {onDiscard && (
            <Button variant="ghost" size="sm" icon={Trash2} tip="Take the draft out of the plan" onClick={onDiscard}>
              Discard
            </Button>
          )}
        </>
      ) : (
        <span
          role="status"
          className={`flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap ${working ? 'text-run-text' : 'text-fg-3'}`}
        >
          {working && <Spinner size="xs" />}
          <span className="max-w-96 truncate">{now.text}</span>
        </span>
      )}
      {!!tbd?.length && (
        <span className="ml-auto flex min-w-0 items-center gap-x-2 overflow-hidden whitespace-nowrap">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-wait-text">
            <CircleHelp aria-hidden className="size-3.5" />
            To be decided
          </span>
          {tbd.map((t) => (
            <Button
              key={t.what}
              variant="ghost"
              size="sm"
              disabled={!t.under}
              onClick={() => t.under && onTbd(t.under)}
              className="min-w-0 truncate"
            >
              {t.what}
            </Button>
          ))}
        </span>
      )}
    </div>
  )
}
