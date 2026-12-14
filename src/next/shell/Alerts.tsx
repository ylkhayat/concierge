// Alerts in the next design: their own place on the rail, with the count of what is unseen, opening ONE panel that is
// the list itself. (They were a row inside the Status popover, whose pill opened a second panel on top of the first,
// and nothing on the rail said there was anything to read.)
import { Bell } from 'lucide-react'
import type { RefObject } from 'react'
import type { Alert } from '../../../server/alerts.ts'
import { AlertList } from '../../components/Alerts.tsx'
import { usePinNotifications } from '../../components/PinButton.tsx'
import { Button } from '../../design/Button.tsx'
import { hide, showAt } from '../../design/pop.ts'
import { focusBlock } from '../../deskTime.ts'
import { useNow } from '../../lib.ts'
import { useAlerts } from '../../live.ts'

const fresh = (a: Alert) => !a.seen || a.seen < a.at

/** The rail's button: a bell, and how many alerts are unseen (none: the bell alone, quiet). */
export function AlertsButton({ pop, labelled }: { pop: RefObject<HTMLDivElement | null>; labelled: boolean }) {
  const n = useAlerts().filter(fresh).length, held = focusBlock() // in a focus block the alerts wait, faded, until it ends
  return (
    <Button variant="ghost" label="Alerts" tip={n ? `${n} alert${n === 1 ? '' : 's'} not seen yet` : 'Alerts: nothing new'} tipSide="right" aria-haspopup="dialog"
            onClick={(e) => { const p = pop.current; if (!p) return; if (p.matches(':popover-open')) hide(p); else showAt(p, e.currentTarget, { side: 'right', align: 'end' }) }}
            className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'} ${held ? 'opacity-40' : ''}`}>
      <span className="relative">
        <Bell aria-hidden className="size-5" />
        {n > 0 && <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-wait px-1 text-center text-micro font-semibold tabular-nums leading-4 text-on-accent">{n}</span>}
      </span>
      {labelled && <span className="text-micro font-medium">Alerts</span>}
    </Button>
  )
}

/** The panel: the list itself. Mounted for the page's life, so the alerts' notifications go on while it is shut. */
export function AlertsPopover({ pop, onOpen }: { pop: RefObject<HTMLDivElement | null>; onOpen: (a: Alert) => void }) {
  const alerts = useAlerts(), now = useNow()
  usePinNotifications(alerts, onOpen)
  return (
    <div ref={pop} popover="auto" role="dialog" aria-label="Alerts" className="pop rail-pop max-h-144 w-96 overflow-y-auto overscroll-contain rounded-card bg-surface-2 p-1.5 shadow-e2">
      <AlertList alerts={alerts} now={now} onOpen={onOpen} onDone={() => hide(pop.current)} />
    </div>
  )
}
