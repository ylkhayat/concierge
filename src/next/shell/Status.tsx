// Health, said only when something is wrong. The rail keeps one place for it: empty while everything works, and when
// something doesn't, the one word of the worst problem (Offline, Sign in, Budget…). Pressing it goes to the fix (a
// Settings page, or a reload); there is no panel to open and read. What used to sit in a status panel lives where it
// is used: the publish switch beside Send, agents on Agents, machines, spend and versions in Settings.
import { AlertTriangle, ArrowUpCircle, Check, RefreshCw, WifiOff, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAct } from '../../act.ts'
import { Spinner } from '../../design/Spinner.tsx'
import { api } from '../../lib.ts'
import { useLoad } from '../../components/Load.tsx'
import { Button } from '../../design/Button.tsx'
import { TONE } from '../../design/tone.ts'
import { useConnected, useHealthOf } from '../../live.ts'
import { refresh, useApi } from '../../query.ts'
import type { SettingsTab } from '../../settings/shared.ts'
import { sha, VERSION } from '../../version.ts'
import { troublesOf, type Trouble } from './statusState.ts'

const ICON: Partial<Record<Trouble['id'], LucideIcon>> = { offline: WifiOff, reload: RefreshCw, update: ArrowUpCircle }

/** What is wrong now, worst first (statusState.ts troublesOf), from what the page already reads. */
export function useTroubles(): Trouble[] {
  const connected = useConnected(),
    load = useLoad()
  const h = useHealthOf((x) => ({
    error: !!x.pollError,
    slowed: x.traffic?.slowedUntil,
    cap: x.settings?.dailyBudgetUsd ?? null,
    spent: x.spentToday ?? 0,
  }))
  const claude = useApi<{ loggedIn?: boolean }>('/claude-auth', { staleTime: 60_000 }).data?.loggedIn
  const u = useApi<{ version?: string; deployed?: string; latest?: { sha: string } }>('/update', {
    staleTime: 60_000,
  }).data
  if (!h) return [] // not read yet: nothing is known to be wrong
  const runs = u?.version ? sha(u.version) : u?.deployed
  return troublesOf({
    connected,
    syncFailed: h.error,
    syncPaused: !!h.slowed && h.slowed > Date.now(),
    claude,
    machinesDown: (load?.machines ?? []).filter((m) => !m.up).length,
    machinesUp: (load?.machines ?? []).filter((m) => m.up).length + 1, // (this machine answers: you are reading it)
    budgetPct: h.cap ? (h.spent / h.cap) * 100 : undefined,
    stale: !!u?.version && u.version !== VERSION,
    behind: !!u?.latest && !!runs && !u.latest.sha.startsWith(runs) && !runs.startsWith(u.latest.sha),
  })
}

type UpdateView = {
  version?: string
  deployed?: string
  latest?: { sha: string }
  status?: { busy?: boolean; text?: string }
}
const behindOf = (u?: UpdateView) => {
  const runs = u?.version ? sha(u.version) : u?.deployed
  return !!u?.latest && !!runs && !u.latest.sha.startsWith(runs) && !runs.startsWith(u.latest.sha)
}
/**
 * Update, from the rail: one press looks for a newer version and takes it at once (no Settings page in between), says
 * so while it builds and restarts, and the page reloads onto it when it is in. `current`: just looked, nothing newer.
 */
export function useUpdate() {
  const u = useApi<UpdateView>('/update', { staleTime: 60_000 }).data
  const [current, setCurrent] = useState(false)
  const act = useAct(async () => {
    const r = (await api('/update?check=1')) as UpdateView
    if (r.status?.busy) return
    if (behindOf(r)) await api('/update', {})
    else {
      setCurrent(true)
      setTimeout(() => setCurrent(false), 4000)
    }
    refresh('/update')
  })
  const busy = act.pending || !!u?.status?.busy
  const [watched, setWatched] = useState(false)
  useEffect(() => {
    if (!busy) return
    setWatched(true)
    // only while an update is under way: its steps are not on the live channel, so it is read again after each answer
    const t = setTimeout(() => refresh('/update'), 3000)
    return () => clearTimeout(t)
  }, [busy, u])
  const stale = !!u?.version && u.version !== VERSION
  useEffect(() => {
    if (watched && stale && !busy) location.reload()
  }, [watched, stale, busy])
  return { busy, current, behind: behindOf(u), says: u?.status?.text, error: act.error, run: () => void act.run() }
}

/** What pressing a trouble does: its Settings page, a reload, the update itself, or nothing where only waiting helps. */
export const fixOf = (t: Trouble, onSettings: (tab: SettingsTab) => void, update?: () => void) =>
  t.id === 'reload'
    ? () => location.reload()
    : t.id === 'update' && update
      ? update
      : t.fix
        ? () => onSettings(t.fix!)
        : undefined

/** The rail's place for it: a problem when there is one; otherwise Update, quiet until there is one to take. */
export function TroubleButton({ labelled, onSettings }: { labelled: boolean; onSettings: (tab: SettingsTab) => void }) {
  const all = useTroubles(),
    t = all[0],
    up = useUpdate()
  const size = labelled ? 'h-14' : 'h-11'
  if (!t || t.id === 'update' || up.busy) {
    const word = up.busy ? 'Updating' : up.current ? 'Latest' : 'Update'
    return (
      <Button
        variant="ghost"
        label={up.busy ? `Updating: ${up.says ?? 'under way'}` : 'Update Concierge'}
        tip={
          up.error ??
          (up.busy
            ? (up.says ?? 'Updating')
            : up.current
              ? 'This is the latest version'
              : up.behind
                ? 'A newer version is out: press to update now'
                : 'Look for a newer version and update to it')
        }
        tipSide="right"
        disabled={up.busy}
        onClick={up.run}
        className={`w-full flex-col gap-0.5 px-0 ${size} ${up.error ? 'text-fail-text' : up.busy ? 'text-run-text' : up.behind ? 'text-accent-text' : 'text-fg-3'}`}
      >
        {up.busy ? (
          <Spinner size="lg" />
        ) : up.current ? (
          <Check aria-hidden className="size-5 text-ok-text" />
        ) : (
          <ArrowUpCircle aria-hidden className="size-5" />
        )}
        {labelled && <span className="text-micro font-medium">{word}</span>}
      </Button>
    )
  }
  const Icon = ICON[t.id] ?? AlertTriangle
  const tone = t.tone === 'accent' ? 'text-accent-text' : TONE[t.tone].text
  return (
    <Button
      variant="ghost"
      label={`${t.word}: ${t.says}`}
      tip={all.map((x) => x.says).join('\n')}
      tipSide="right"
      onClick={fixOf(t, onSettings)}
      className={`w-full flex-col gap-0.5 px-0 ${size} ${tone}`}
    >
      <Icon aria-hidden className="size-5" />
      {labelled && <span className="text-micro font-medium">{t.word}</span>}
    </Button>
  )
}
