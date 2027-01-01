// The board pane's strip: ONE row, the page's bar height, always there. At its start the plan's own link (the initiative it is
// part of, or its projects), then what the planner is changing right now, else the draft waiting for you (its details; Apply is
// the head's one primary), else that nothing is changing; at its end, in a width of its own, the decisions still open. Its states
// take turns in the same row (a row that appears and goes pushed the board down each time a reply began or ended), and what is
// in it is cut with an ellipsis, never wrapped. When the pane is narrow the plan's link gives way first (down to its icon and a
// few letters), then the sentence; the buttons (Details, Discard, the open decisions) keep their words at every width.
import { CircleHelp, Flag, Layers, Target, Ticket, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Plan } from '../../server/plans.ts'
import { Button } from '../design/Button.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Menu } from '../design/Menu.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Bar } from '../next/kit/Page.tsx'
import type { NowLine } from './dock.ts'

export function PaneStrip({
  now,
  draft,
  lead,
  tbd,
  nodes,
  onTbd,
  onDiscard,
  skip,
}: {
  /** the plan's boxes: a decision says which box it hangs over, and under which epic */
  nodes?: Plan['nodes']
  now: NowLine
  /** the draft waiting, drawn by the scenario bar in this row (its details open from it) */
  draft?: ReactNode
  /** at the start: a menu chip (part of, its projects) */
  lead?: ReactNode
  tbd?: Plan['tbd']
  onTbd: (id: string) => void
  onDiscard?: () => void
  /** ends the challenge under way */
  skip?: ReactNode
}) {
  const working = now.kind === 'working' || now.kind === 'creating' || now.kind === 'challenging'
  return (
    <Bar
      className="plan-strip text-small"
      end={
        // the decisions still open: one control of a width of its own at the end of the row (the chips it replaces took what the
        // left was not using, and moved with it); each opens what it hangs over
        tbd?.length ? (
          <Menu
            variant="ghost"
            size="sm"
            icon={CircleHelp}
            label="Decisions still open"
            align="end"
            items={tbd.map((t) => {
              const n = nodes?.find((x) => x.id === t.under)
              const epic = n?.kind === 'ticket' ? nodes?.find((x) => x.id === n.parent) : undefined
              return {
                id: t.what,
                label: t.what,
                icon: n
                  ? n.kind === 'goal'
                    ? Target
                    : n.kind === 'ticket'
                      ? Ticket
                      : n.kind === 'epic'
                        ? Layers
                        : Flag
                  : undefined,
                hint: (epic ?? n)?.short ?? (epic ?? n)?.title,
                disabled: !t.under,
                onSelect: () => t.under && onTbd(t.under),
              }
            })}
            className="text-wait-text"
          >
            To be decided {tbd.length}
          </Menu>
        ) : undefined
      }
    >
      {/* one line that does not wrap: the link is a button with long words, so on this line it may be cut */}
      <Cluster wrap={false} gap={2} className="min-w-0 flex-1">
        {lead}
        {/* never narrower than what must stay whole in it (min-content: the sentence counts for its floor only) */}
        <span data-strip={now.kind} className="flex min-w-min flex-1 items-center gap-2">
          {draft && now.kind === 'draft' ? (
            <>
              {draft}
              {onDiscard && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Trash2}
                  label="Discard"
                  tip="Discard the draft"
                  onClick={onDiscard}
                  className="shrink-0"
                >
                  {/* (a pane with little room keeps the bin alone: planboard.css) */}
                  <span className="strip-word">Discard</span>
                </Button>
              )}
            </>
          ) : now.kind === 'idle' ? null : (
            <span
              role="status"
              className={`flex min-w-min flex-1 items-center gap-1.5 ${working ? 'text-run-text' : 'text-fg-3'}`}
            >
              {working && <Spinner size="xs" />}
              <span className="strip-say truncate">{now.text}</span>
              {now.kind === 'challenging' && skip}
            </span>
          )}
        </span>
      </Cluster>
    </Bar>
  )
}
