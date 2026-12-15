// The Status control: is everything able to work, and what is it costing. The button is a dot (the sync's colour); its
// popover is a compact dashboard: one word with a dot, then the parts as rows (an icon, a name, a value, a tiny meter
// where a number has a limit, and the one action a problem has). Only what the page already has: /health, /load, the
// Claude sign-in and the Linear key. It stays mounted while shut (the update's own check goes on).
import { Bot, Coins, Gauge, KeyRound, RefreshCw, Server, Upload, ArrowUpCircle, type LucideIcon } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import type { Act } from '../../act.ts'
import { useLoad } from '../../components/Load.tsx'
import { ScopeSwitch } from '../../components/Machine.tsx'
import { UpdateChip } from '../../components/StatusChips.tsx'
import { Button } from '../../design/Button.tsx'
import { Meter } from '../../design/Meter.tsx'
import { hide, showAt, type Place } from '../../design/pop.ts'
import { TONE, type Tone } from '../../design/tone.ts'
import { Tip } from '../../design/Tip.tsx'
import type { Me } from '../../lib.ts'
import { short } from '../../time.ts'
import { useConnected, useExecOf, useHealth, useHealthOf } from '../../live.ts'
import { useApi } from '../../query.ts'
import { useScope } from '../../scope.ts'
import type { SettingsTab } from '../../settings/shared.ts'
import { NEAR, WORD, overallOf, publishOf } from './statusState.ts'
import { PublishSwitch, usePublish } from '../../components/PublishSwitch.tsx'

type Sync = { tone: 'ok' | 'wait' | 'fail' | 'idle'; says: string }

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
  if (pop.matches(':popover-open')) hide(pop)
  else showAt(pop, anchor, place)
}

/** The rail's button: an icon, the sync's colour as a dot, and how many alerts are unseen. */
export function StatusButton({ pop, labelled }: { pop: RefObject<HTMLDivElement | null>; labelled: boolean }) {
  const { sync, over, tone } = useStatus()
  return (
    <Button
      variant="ghost"
      label="Status"
      tip={`Status: ${over.state === 'good' ? sync.says : `${WORD[over.state]}, ${over.why[0].toLowerCase()}`}`}
      tipSide="right"
      aria-haspopup="dialog"
      onClick={(e) => toggleStatus(pop.current, e.currentTarget, { side: 'right', align: 'end' })}
      className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'}`}
    >
      <span className="relative">
        <Gauge aria-hidden className="size-5" />
        <span
          aria-hidden
          className={`absolute -bottom-0.5 -right-1 size-2.5 rounded-full ring-2 ring-bg-app ${TONE[tone].dot}`}
        />
      </span>
      {labelled && <span className="text-micro font-medium">Status</span>}
    </Button>
  )
}

/** One part of the status: its icon and name, its value (the children), and the one action a problem has. */
function Part({
  icon: Icon,
  name,
  tip,
  action,
  below,
  children,
}: {
  icon: LucideIcon
  name: string
  tip: ReactNode
  action?: ReactNode
  /** the value on a line of its own under the name (a list that wraps) */ below?: boolean
  children: ReactNode
}) {
  const value = (
    <span
      className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-fg-1 ${below ? 'pb-2 pl-6' : 'flex-1 justify-end'}`}
    >
      {children}
    </span>
  )
  return (
    <Tip text={tip} focusable side="left" className="w-full">
      <div className={`flex w-full px-4 text-small ${below ? 'flex-col' : ''}`}>
        <div className="flex min-h-9 w-full items-center gap-2.5">
          <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
          <span className="w-16 shrink-0 text-fg-2">{name}</span>
          {below && <span className="flex-1" />}
          {!below && value}
          {action}
        </div>
        {below && value}
      </div>
    </Tip>
  )
}
const Dot = ({ tone }: { tone: Tone }) => (
  <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${TONE[tone].dot}`} />
)
const Mark = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 ${tone === 'fail' ? 'text-fail-text' : ''}`}>
    <Dot tone={tone} />
    {children}
  </span>
)
const OVERALL_TONE = { good: 'ok', degraded: 'wait', down: 'fail' } as const satisfies Record<string, Tone>

/** Everything the panel and the rail's dot read: the parts, and the one word they make. */
function useStatus() {
  const sync = useSync(),
    health = useHealth(),
    load = useLoad(),
    connected = useConnected()
  const claude = useApi<{ loggedIn?: boolean }>('/claude-auth', { staleTime: 60_000 }).data?.loggedIn
  const linear = useExecOf((e) => e.hasKey)
  const cap = health?.settings?.dailyBudgetUsd ?? null,
    spent = health?.spentToday ?? 0,
    pct = cap ? (spent / cap) * 100 : undefined
  const machines = load?.machines ?? [],
    down = machines.filter((m) => !m.up)
  const over = overallOf({
    connected,
    syncFailed: sync.tone === 'fail' && connected,
    syncPaused: sync.tone === 'wait',
    claude,
    machinesDown: down.length,
    budgetPct: pct,
  })
  const tone: Tone = health ? OVERALL_TONE[over.state] : 'idle'
  return { sync, health, load, claude, linear, cap, spent, pct, machines, down, over, tone }
}

/** Whether the agent may publish, with what waits for it while it may not (an align, a PRD decision). */
function PublishRow() {
  const waiting = useHealthOf((h) => h.publishWaiting?.length ?? 0)
  if (usePublish() === undefined) return null
  return (
    <Part icon={Upload} name="Publishing" tip="Whether the agent may push and post without asking">
      {(waiting ?? 0) > 0 && <span className="truncate text-fg-3">{waiting} waiting</span>}
      <PublishSwitch tipSide="left" />
    </Part>
  )
}

/** The popover itself: one per shell, mounted for the page's life. Everything in it is read in place. */
export function StatusPopover({
  pop,
  me,
  refresh,
  onSettings,
  onAgents,
}: {
  pop: RefObject<HTMLDivElement | null>
  me?: Me
  refresh: Act<[], unknown>
  onSettings: (tab: SettingsTab) => void
  onAgents: () => void
}) {
  const { sync, health, load, claude, linear, cap, spent, pct, machines, down, over, tone } = useStatus(),
    { several } = useScope()
  const go = (tab: SettingsTab) => {
    hide(pop.current)
    onSettings(tab)
  }
  const maxJobs = health?.settings?.maxJobs,
    running = load ? load.runs.length + load.strays : 0
  const publish = publishOf(health)
  const bad = (t: boolean) => (t ? 'fail' : 'ok') as Tone
  return (
    <div
      ref={pop}
      popover="auto"
      role="dialog"
      aria-label="Status"
      className="pop rail-pop w-112 overflow-visible rounded-card bg-surface-2 py-1 shadow-e2"
    >
      <div className="flex min-h-12 items-center gap-2.5 px-4">
        <Dot tone={tone} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-small font-semibold text-fg-1">{health ? WORD[over.state] : 'Connecting'}</h2>
          {over.why.length > 0 && <p className="truncate text-meta text-fg-3">{over.why.join(' · ')}</p>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={RefreshCw}
          label="Refresh from GitHub and Linear"
          act={refresh}
          why="none"
        />
      </div>
      <div className="border-t border-line py-1">
        <PublishRow />
        <Part
          icon={Bot}
          name="Agents"
          tip={`${running} working${maxJobs ? `, up to ${maxJobs} at once` : ''}${load?.queued ? `, ${load.queued} waiting for a place` : ''}`}
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                hide(pop.current)
                onAgents()
              }}
            >
              Open
            </Button>
          }
        >
          {load ? (
            <>
              {load.queued > 0 && <span className="text-wait-text">{load.queued} queued</span>}
              <span className="tabular-nums">
                {running}
                {maxJobs ? ` of ${maxJobs}` : ' working'}
              </span>
              {maxJobs ? (
                <Meter
                  label="Agents working"
                  value={running}
                  max={maxJobs}
                  size="sm"
                  hotAt={1}
                  className="w-16 shrink-0"
                />
              ) : null}
            </>
          ) : (
            <span className="text-fg-3">Reading…</span>
          )}
        </Part>
        <Part
          icon={Server}
          name="Machines"
          below
          tip={
            machines.length
              ? machines
                  .map((m) => `${m.name}: ${m.up ? `${m.running} of ${m.slots} worktrees in use` : 'down'}`)
                  .join('\n')
              : `${me?.machine ?? 'This machine'} serves this page`
          }
          action={
            down.length ? (
              <Button variant="ghost" size="sm" onClick={() => go('machines')}>
                Open
              </Button>
            ) : undefined
          }
        >
          {machines.length ? (
            machines.map((m) => (
              <Mark key={m.name} tone={m.up ? 'ok' : 'fail'}>
                {m.name}
                {m.up && (
                  <span className="tabular-nums text-fg-3">
                    {m.running}/{m.slots}
                  </span>
                )}
              </Mark>
            ))
          ) : (
            <Mark tone="ok">{me?.machine ?? 'This machine'}</Mark>
          )}
        </Part>
        <Part
          icon={Coins}
          name="Budget"
          tip={cap ? `$${spent.toFixed(2)} spent today of a $${cap} daily cap` : 'No daily cap'}
          action={
            <Button variant="ghost" size="sm" onClick={() => go('usage')}>
              {cap ? 'Usage' : 'Set cap'}
            </Button>
          }
        >
          <span className={`tabular-nums ${pct !== undefined && pct >= NEAR ? 'text-wait-text' : ''}`}>
            ${spent.toFixed(2)}
            {cap ? ` of $${cap}` : ''}
          </span>
          {cap ? (
            <Meter
              label="Spent today"
              value={spent}
              max={cap}
              size="sm"
              tone={pct !== undefined && pct >= 100 ? 'fail' : pct !== undefined && pct >= NEAR ? 'wait' : 'accent'}
              className="w-16 shrink-0"
            />
          ) : null}
        </Part>
        <Part
          icon={KeyRound}
          name="Sign-in"
          tip={`Claude ${claude === false ? 'signed out' : claude ? 'signed in' : 'not read'} · GitHub ${sync.tone === 'fail' ? 'failing' : 'connected'} · Linear ${linear ? 'key set' : 'no key'}`}
          action={
            claude === false || sync.tone === 'fail' ? (
              <Button variant="ghost" size="sm" onClick={() => go('connections')}>
                Sign in
              </Button>
            ) : undefined
          }
        >
          <Mark tone={claude === undefined ? 'idle' : bad(claude === false)}>Claude</Mark>
          <Mark tone={bad(sync.tone === 'fail')}>GitHub</Mark>
          <Mark tone={linear ? 'ok' : 'idle'}>Linear</Mark>
        </Part>
        <Part
          icon={RefreshCw}
          name="Sync"
          tip={sync.tone === 'ok' ? 'GitHub and Linear were read' : sync.says}
          action={
            sync.tone === 'fail' || sync.tone === 'wait' ? (
              <Button variant="ghost" size="sm" act={refresh} why="none">
                Retry
              </Button>
            ) : undefined
          }
        >
          <Mark
            tone={sync.tone === 'fail' ? 'fail' : sync.tone === 'wait' ? 'wait' : sync.tone === 'idle' ? 'idle' : 'ok'}
          >
            {sync.tone === 'ok' ? (health?.lastPollAt ? `${short(health.lastPollAt)} ago` : 'Synced') : sync.says}
          </Mark>
        </Part>
        <Part icon={ArrowUpCircle} name="Version" tip="The build this machine runs">
          <UpdateChip onOpen={() => go('machines')} />
        </Part>
      </div>
      {several && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-meta">
          <span className="text-fg-3">Show</span>
          <ScopeSwitch />
        </div>
      )}
    </div>
  )
}
