// The Status control: what the old shell's footer bar holds, behind one small button. The button is a dot (the sync's
// colour) with a count when alerts are unseen; its popover holds the footer's own parts, unchanged: the machine and
// the scope, the sync and its refresh, the alerts, the spend, the load and the update. They stay mounted while it is
// shut, as they were in the bar (the alerts' notifications and the update's own check go on).
import { Gauge, RefreshCw, Server } from 'lucide-react'
import type { RefObject } from 'react'
import { SpendMeter, SyncState } from '../../App.tsx'
import type { Act } from '../../act.ts'
import { useLoad } from '../../components/Load.tsx'
import { ScopeSwitch } from '../../components/Machine.tsx'
import { UpdateChip } from '../../components/StatusChips.tsx'
import { Button } from '../../design/Button.tsx'
import { hide, showAt, type Place } from '../../design/pop.ts'
import type { Me } from '../../lib.ts'
import { useConnected, useHealth, useHealthOf } from '../../live.ts'
import { useMachineName } from '../../machineNames.ts'
import { useScope } from '../../scope.ts'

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

/** Opens the status popover beside `anchor`, or shuts it when it is open. */
export function toggleStatus(pop: HTMLElement | null, anchor: HTMLElement | null, place: Place) {
  if (!pop || !anchor) return
  if (pop.matches(':popover-open')) hide(pop); else showAt(pop, anchor, place)
}

/** The rail's button: an icon, the sync's colour as a dot, and how many alerts are unseen. */
export function StatusButton({ pop, labelled }: { pop: RefObject<HTMLDivElement | null>; labelled: boolean }) {
  const sync = useSync()
  return (
    <Button variant="ghost" label="Status" tip={`Status: ${sync.says}`} tipSide="right" aria-haspopup="dialog"
            onClick={(e) => toggleStatus(pop.current, e.currentTarget, { side: 'right', align: 'end' })}
            className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'}`}>
      <span className="relative">
        <Gauge aria-hidden className="size-5" />
        <span aria-hidden className={`absolute -bottom-0.5 -right-1 size-2.5 rounded-full ring-2 ring-bg-app ${DOT[sync.tone]}`} />
      </span>
      {labelled && <span className="text-micro font-medium">Status</span>}
    </Button>
  )
}

const ROLE: Record<string, string> = { primary: 'Main machine', standby: 'Standby', worker: 'Worker' }

/** One fact of the popover: its name on the left, its value at the right edge (the values are the bar's own chips, each
 *  with its own padding: at the right edge they line up whatever that is). */
const Row = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex min-h-10 items-center gap-3 px-4 text-meta">
    <span className="shrink-0 text-fg-3">{name}</span>
    <span className="flex min-w-0 flex-1 items-center justify-end gap-1 text-fg-2">{children}</span>
  </div>
)

/** The machine answering this page, in words: its name in full (two lines for a long one, never cut mid-popover), its
 *  part in the fleet and its build, and where you are reading from when that is another device. */
function MachineBlock({ me }: { me?: Me }) {
  const called = useMachineName()
  const name = me?.machine, v = me?.viewer, s = me?.serving
  const serving = !name ? 'This machine' : called(name) === name ? name[0].toUpperCase() + name.slice(1) : called(name)
  const from = v && !v.here ? called(v.device ?? '') || v.ip || 'another device' : undefined
  const facts = [s?.role && ROLE[s.role], s?.version && `build ${s.version}`].filter(Boolean).join(' · ')
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-ctl bg-fill text-fg-2"><Server aria-hidden className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words text-small font-medium text-fg-1">{serving}</p>
        <p className="truncate text-meta text-fg-3">{facts || (v?.here ? 'You are on it' : 'Serving this page')}</p>
        {from && <p className="mt-0.5 line-clamp-2 break-words text-meta text-fg-3">You are on <span className="text-fg-2">{from}</span></p>}
        {s?.control === false && <p className="mt-0.5 text-meta text-wait-text">It follows the main machine: changes wait for that one.</p>}
      </div>
    </div>
  )
}

/** What the agents are doing and what on this machine needs a look, in words (the bar's ribbon, without its panel). */
function LoadWords() {
  const load = useLoad()
  if (!load) return <span className="text-fg-3">Reading…</span>
  const { machine: m, total } = load, running = load.runs.length + load.strays
  const issues = [total.cpu >= m.cores * 75 && 'machine busy', m.freeMb < 1024 && 'memory low', m.diskFreeGb != null && m.diskFreeGb < 10 && 'disk almost full'].filter(Boolean)
  return (
    <span className="truncate">
      {running ? `${running} agent${running === 1 ? '' : 's'} working` : 'Agents idle'}{load.queued > 0 && `, ${load.queued} queued`}
      {issues.length > 0 && <span className="text-wait-text"> · {issues.join(', ')}</span>}
    </span>
  )
}

/** The popover itself: one per shell, mounted for the page's life. Everything in it is read in place: nothing here
 *  opens a second panel (the alerts have their own place on the rail; spend and load say their figure and link on). */
export function StatusPopover({ pop, me, refresh, onSettings, onAgents }: {
  pop: RefObject<HTMLDivElement | null>; me?: Me; refresh: Act<[], unknown>
  onSettings: (tab: 'usage' | 'machines') => void; onAgents: () => void
}) {
  const sync = useSync(), health = useHealth()
  const { several } = useScope()
  const shut = () => hide(pop.current)
  return (
    <div ref={pop} popover="auto" role="dialog" aria-label="Status" className="pop rail-pop w-88 overflow-visible rounded-card bg-surface-2 py-1 shadow-e2">
      {/* how the sync stands, said first and largest: the one thing the dot on the rail stands for */}
      <div className="flex min-h-12 items-center gap-2.5 px-4">
        <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${DOT[sync.tone]}`} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-small font-semibold text-fg-1">{sync.says}</h2>
          {/* the sync's own words only when they add something: all well is said by the headline alone */}
          {sync.tone !== 'ok' && <div className="truncate text-meta text-fg-3"><SyncState mode="review" /></div>}
        </div>
        <Button variant="ghost" size="sm" icon={RefreshCw} label="Refresh from GitHub and Linear" act={refresh} why="none" />
      </div>
      <div className="border-t border-line">
        <MachineBlock me={me} />
        {several && <div className="flex items-center justify-between gap-3 px-4 pb-3 text-meta"><span className="text-fg-3">Show</span><ScopeSwitch /></div>}
      </div>
      {/* today's spend against the budget and the week, drawn here (the bar's chip opened a panel for it) */}
      <div className="border-t border-line p-1.5">
        {health ? <SpendMeter health={health} onOpen={() => { shut(); onSettings('usage') }} /> : <Row name="Spend"><span className="text-fg-3">Not read yet</span></Row>}
      </div>
      <div className="border-t border-line py-1">
        <Row name="Agents"><LoadWords /><Button variant="ghost" size="sm" onClick={() => { shut(); onAgents() }}>Open</Button></Row>
        <Row name="Version"><UpdateChip onOpen={() => { shut(); onSettings('machines') }} /></Row>
      </div>
    </div>
  )
}
