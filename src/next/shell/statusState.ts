// The Status panel's one word, from its parts: can everything work, and is anything near a limit. Pure.
export type Overall = 'good' | 'degraded' | 'down'
export type Parts = {
  connected: boolean
  /** the GitHub sync failed */ syncFailed: boolean
  /** GitHub asked us to slow down */ syncPaused: boolean
  /** the claude.ai sign-in: false is signed out (agents may still run on the token: degraded), undefined not read yet */ claude?: boolean
  machinesDown: number
  /** today's spend as a share of the cap, none without a cap */ budgetPct?: number
}
/** Budget share from which it is said to be near the cap. */
export const NEAR = 80

export function overallOf(p: Parts): { state: Overall; why: string[] } {
  const down = [!p.connected && 'Not connected', p.syncFailed && 'GitHub sync failed'].filter(Boolean) as string[]
  if (down.length) return { state: 'down', why: down }
  const slow = [
    p.syncPaused && 'GitHub paused the sync',
    p.claude === false && 'Claude signed out',
    p.machinesDown > 0 && `${p.machinesDown} machine${p.machinesDown === 1 ? '' : 's'} down`,
    p.budgetPct !== undefined && p.budgetPct >= NEAR && (p.budgetPct >= 100 ? 'Budget spent' : 'Budget near the cap'),
  ].filter(Boolean) as string[]
  return slow.length ? { state: 'degraded', why: slow } : { state: 'good', why: [] }
}
export const WORD: Record<Overall, string> = { good: 'All good', degraded: 'Degraded', down: 'Down' }

/** The publish setting as /health serves it when it does (another builder adds it): "Read-only" or "On"; none when not served. */
export function publishOf(health: object | undefined): 'Read-only' | 'On' | undefined {
  const v = (health as { publish?: unknown } | undefined)?.publish
  if (v === undefined || v === null) return undefined
  if (typeof v === 'boolean') return v ? 'On' : 'Read-only'
  if (typeof v === 'string') return /^(on|enabled|live|allow)/i.test(v) ? 'On' : 'Read-only'
  const o = v as { on?: boolean; readOnly?: boolean; enabled?: boolean }
  if (o.readOnly !== undefined) return o.readOnly ? 'Read-only' : 'On'
  if (o.on !== undefined || o.enabled !== undefined) return (o.on ?? o.enabled) ? 'On' : 'Read-only'
  return undefined
}
