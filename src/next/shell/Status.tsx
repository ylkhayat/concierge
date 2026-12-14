// The Status control: what the old shell's footer bar holds, behind one small button. The button is a dot (the sync's
// colour) with a count when alerts are unseen; its popover holds the footer's own parts, unchanged: the machine and
// the scope, the sync and its refresh, the alerts, the spend, the load and the update. They stay mounted while it is
// shut, as they were in the bar (the alerts' notifications and the update's own check go on).
import { Activity, RefreshCw } from 'lucide-react'
import type { RefObject } from 'react'
import type { Alert } from '../../../server/alerts.ts'
import type { Target } from '../../../server/load.ts'
import { AlertsLive, SpendLive, SyncState } from '../../App.tsx'
import type { Act } from '../../act.ts'
import { Load, LoadRibbon } from '../../components/Load.tsx'
import { Machine, ScopeSwitch } from '../../components/Machine.tsx'
import { UpdateChip } from '../../components/StatusChips.tsx'
import { Button } from '../../design/Button.tsx'
import { hide, showAt, type Place } from '../../design/pop.ts'
import { focusBlock } from '../../deskTime.ts'
import type { Me } from '../../lib.ts'
import { useAlerts, useConnected, useHealthOf } from '../../live.ts'
import { useApi } from '../../query.ts'
import type { Say } from '../../toast.ts'

type Sync = { tone: 'ok' | 'wait' | 'fail' | 'idle'; says: string }
const DOT = { ok: 'bg-ok', wait: 'bg-wait', fail: 'bg-fail', idle: 'bg-fg-4' }

/** How the sync stands, in one colour and a few words (the popover's own line says the rest). */
function useSync(): Sync {
  const connected = useConnected()
  const h = useHealthOf((x) => ({ error: !!x.pollError, slowed: x.traffic?.slowedUntil }))
  if (!h) return { tone: 'idle', says: 'Connecting' }
  if (!connected) return { tone: 'fail', says: 'Reconnecting' }
  if (h.slowed && h.slowed > Date.now()) return { tone: 'wait', says: 'GitHub paused the sync' }
  if (h.error) return { tone: 'fail', says: 'The GitHub sync failed' }
  return { tone: 'ok', says: 'Synced' }
}
/** Alerts not seen yet (as the alerts' own pill counts them). */
const useUnseen = () => useAlerts().filter((a) => !a.seen || a.seen < a.at).length

/** Opens the status popover beside `anchor`, or shuts it when it is open. */
export function toggleStatus(pop: HTMLElement | null, anchor: HTMLElement | null, place: Place) {
  if (!pop || !anchor) return
  if (pop.matches(':popover-open')) hide(pop); else showAt(pop, anchor, place)
}

/** The rail's button: an icon, the sync's colour as a dot, and how many alerts are unseen. */
export function StatusButton({ pop, labelled }: { pop: RefObject<HTMLDivElement | null>; labelled: boolean }) {
  const sync = useSync(), unseen = useUnseen()
  return (
    <Button variant="ghost" label="Status" tip={`Status: ${sync.says}${unseen ? `, ${unseen} alert${unseen === 1 ? '' : 's'}` : ''}`} tipSide="right" aria-haspopup="dialog"
            onClick={(e) => toggleStatus(pop.current, e.currentTarget, { side: 'right', align: 'end' })}
            className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'}`}>
      <span className="relative">
        <Activity aria-hidden className="size-5" />
        <span aria-hidden className={`absolute -bottom-0.5 -right-1 size-2.5 rounded-full ring-2 ring-bg-app ${DOT[sync.tone]}`} />
        {unseen > 0 && <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-wait px-1 text-center text-micro font-semibold tabular-nums leading-4 text-on-accent">{unseen}</span>}
      </span>
      {labelled && <span className="text-micro font-medium">Status</span>}
    </Button>
  )
}

const Line = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex min-h-9 items-center gap-3 text-meta text-fg-3">
    <span className="w-16 shrink-0 text-fg-4">{name}</span>
    <span className="flex min-w-0 flex-1 items-center gap-1">{children}</span>
  </div>
)

/** The popover itself: one per shell, mounted for the page's life. */
export function StatusPopover({ pop, me, refresh, toast, onAlert, onSettings, onOpen }: {
  pop: RefObject<HTMLDivElement | null>; me?: Me; refresh: Act<[], unknown>; toast: Say
  onAlert: (a: Alert) => void; onSettings: (tab: 'usage' | 'machines') => void
  onOpen: (t: Target) => void
}) {
  const unseen = useUnseen(), known = useHealthOf(() => true)
  const load = useApi('/load', { retry: false }) // the ribbon speaks once the load is read; until then (or when it cannot be) the row says so
  const shut = () => hide(pop.current)
  return (
    <div ref={pop} popover="auto" role="dialog" aria-label="Status" className="pop w-80 overflow-visible rounded-card bg-surface-2 p-3 shadow-e2">
      <h2 className="label px-0.5 pb-1 text-fg-4">Status</h2>
      <Line name="Machine"><Machine me={me} /><ScopeSwitch />{!me?.machine && <span>This machine</span>}</Line>
      <Line name="Sync">
        <SyncState mode="review" />
        <span className="flex-1" />
        <Button variant="ghost" size="sm" icon={RefreshCw} label="Refresh from GitHub and Linear" act={refresh} why="none" />
      </Line>
      {/* in a focus block the alerts wait, faded, until it ends (as in the bar) */}
      <Line name="Alerts"><span className={focusBlock() ? 'pointer-events-none opacity-30' : 'contents'}><AlertsLive onOpen={(a) => { shut(); onAlert(a) }} /></span>{!unseen && <span>Nothing unseen</span>}</Line>
      <Line name="Spend"><SpendLive onOpen={() => { shut(); onSettings('usage') }} />{!known && <span>Not read yet</span>}</Line>
      <Line name="Load"><Load toast={toast} onOpen={(t) => { shut(); onOpen(t) }} />{load.data ? <LoadRibbon /> : <span>{load.isError ? 'Not available' : 'Reading…'}</span>}</Line>
      <Line name="Update"><UpdateChip onOpen={() => { shut(); onSettings('machines') }} /></Line>
    </div>
  )
}
