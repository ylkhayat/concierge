// Health, said only when something is wrong. The rail keeps one place for it: empty while everything works, and when
// something doesn't, the one word of the worst problem (Offline, Sign in, Budget…). Pressing it goes to the fix (a
// Settings page, or a reload); there is no panel to open and read. What used to sit in a status panel lives where it
// is used: the publish switch beside Send, agents on Agents, machines, spend and versions in Settings.
import { AlertTriangle, ArrowUpCircle, RefreshCw, WifiOff, type LucideIcon } from 'lucide-react'
import { useLoad } from '../../components/Load.tsx'
import { Button } from '../../design/Button.tsx'
import { TONE } from '../../design/tone.ts'
import { useConnected, useHealthOf } from '../../live.ts'
import { useApi } from '../../query.ts'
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

/** What pressing a trouble does: its Settings page, a reload, or nothing where only waiting helps. */
export const fixOf = (t: Trouble, onSettings: (tab: SettingsTab) => void) =>
  t.id === 'reload' ? () => location.reload() : t.fix ? () => onSettings(t.fix!) : undefined

/** The rail's place for it: as tall with nothing in it, so nothing beside it moves when a problem comes or goes. */
export function TroubleButton({ labelled, onSettings }: { labelled: boolean; onSettings: (tab: SettingsTab) => void }) {
  const all = useTroubles(),
    t = all[0]
  const size = labelled ? 'h-14' : 'h-11'
  if (!t) return <span aria-hidden className={`block w-full ${size}`} />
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
