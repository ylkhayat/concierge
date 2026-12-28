// While you were away: one line under the Inbox's head, once you are back after half an hour or more and something
// happened. Four numbers (shared/signals.ts AWAY_SIGNAL), each the way to its list. It goes when you close it, or with
// the Inbox when you leave it (useLeftInbox), on every device; it is there before the rows are, so it moves none.
import { formatDistanceStrict } from 'date-fns'
import { CircleCheck, CircleX, GitMerge, Moon, ThumbsUp, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { AwayView } from '../../../server/app/signals.ts'
import { AWAY_SIGNAL, type Scope } from '../../../shared/signals.ts'
import { useAct } from '../../act.ts'
import { Button, IconButton } from '../../design/Button.tsx'
import { Count } from '../../design/Count.tsx'
import { api, useNow } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { useSignals } from '../../signals.ts'

export type AwayPart = keyof typeof AWAY_SIGNAL
const PARTS = Object.keys(AWAY_SIGNAL) as AwayPart[]
const LOOK: Record<AwayPart, [LucideIcon, string]> = {
  finished: [CircleCheck, 'Shows the runs that ended'],
  merged: [GitMerge, 'Shows what was merged, day by day'],
  approved: [ThumbsUp, 'Shows them under All clear'],
  failed: [CircleX, 'Shows the runs that ended'],
}

/** Whether its answer is in (the rows wait for it), and the time away it speaks of. */
export function useAwayRead() {
  const q = useApi<AwayView>('/away')
  return { read: !!q.data || !!q.error, away: q.data?.away }
}
const useRead = () => useAct(() => api('/away/read', {}))
let shown = false
/** You went from the Inbox to another place of the app: the line that was there is read. */
export function useLeftInbox(inInbox: boolean) {
  const { run } = useRead(),
    was = useRef(inInbox)
  useEffect(() => {
    if (was.current && !inInbox && shown) void run() // (it failed: the line is still there the next time)
    was.current = inInbox
  }, [inInbox, run])
}

export function Meanwhile({ scope, onOpen }: { scope: Scope; onOpen: (part: AwayPart) => void }) {
  const { away } = useAwayRead(),
    n = useSignals(scope),
    now = useNow(),
    close = useRead()
  const parts = PARTS.filter((p) => n?.[AWAY_SIGNAL[p]]),
    on = !!away && parts.length > 0
  useEffect(() => {
    shown = on
  }, [on])
  if (!on) return null
  return (
    <section aria-label="While you were away" className="inbox-meanwhile">
      <div>
        <p>
          <Moon aria-hidden />
          <span>
            While you were away{' '}
            <b>{formatDistanceStrict(new Date(away.from), away.to ? new Date(away.to) : new Date(now))}</b>
          </span>
        </p>
        <ul>
          {parts.map((p) => {
            const [icon, tip] = LOOK[p]
            return (
              <li key={p} data-part={p}>
                <Button variant="ghost" size="sm" icon={icon} tip={tip} tipSide="bottom" onClick={() => onOpen(p)}>
                  <Count name={AWAY_SIGNAL[p]} scope={scope} words className="text-fg-1" />
                </Button>
              </li>
            )
          })}
        </ul>
      </div>
      <IconButton
        icon={X}
        size="sm"
        label="Close"
        tip={close.error}
        busy={close.pending}
        onClick={() => void close.run()}
      />
    </section>
  )
}
