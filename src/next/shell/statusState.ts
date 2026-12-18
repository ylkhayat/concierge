// What the rail says about the app's health, from its parts: can everything work, and is anything near a limit. Pure.
export type Parts = {
  connected: boolean
  /** the GitHub sync failed */ syncFailed: boolean
  /** GitHub asked us to slow down */ syncPaused: boolean
  /** the claude.ai sign-in: false is signed out, undefined not read yet */ claude?: boolean
  machinesDown: number
  /** machines that answer now (this one counts): the setup works on its own, so another being off is not trouble */ machinesUp?: number
  /** today's spend as a share of the cap, none without a cap */ budgetPct?: number
  /** this tab is older than the server it talks to */ stale?: boolean
  /** a newer version is out than the one running */ behind?: boolean
}
/** Budget share from which it is said to be near the cap. */
export const NEAR = 80

/**
 * What is wrong, worst first, each with the one word the rail shows and where its fix is. Nothing wrong is an empty
 * list, and the rail then shows nothing: a healthy app says nothing about its health.
 */
export type Trouble = {
  id: 'offline' | 'sync' | 'paused' | 'claude' | 'machines' | 'budget' | 'reload' | 'update'
  word: string
  says: string
  tone: 'fail' | 'wait' | 'accent'
  /** the Settings page that fixes it; none where only waiting or one press does */
  fix?: 'connections' | 'accounts' | 'machines' | 'usage'
}
export function troublesOf(p: Parts): Trouble[] {
  const pct = p.budgetPct
  const all: (Trouble | false | undefined)[] = [
    !p.connected && { id: 'offline', word: 'Offline', says: 'Not connected to Concierge: trying again', tone: 'fail' },
    p.connected &&
      p.syncFailed && { id: 'sync', word: 'Sync', says: 'The GitHub sync failed', tone: 'fail', fix: 'connections' },
    p.claude === false && {
      id: 'claude',
      word: 'Sign in',
      says: 'Claude is signed out',
      tone: 'fail',
      fix: 'accounts',
    },
    p.machinesDown > 0 &&
      !p.machinesUp && {
        id: 'machines',
        word: 'Machine',
        says: `No machine answers: ${p.machinesDown} down`,
        tone: 'wait',
        fix: 'machines',
      },
    pct !== undefined &&
      pct >= NEAR && {
        id: 'budget',
        word: 'Budget',
        says: pct >= 100 ? 'Today’s budget is spent' : 'Today’s budget is nearly spent',
        tone: pct >= 100 ? 'fail' : 'wait',
        fix: 'usage',
      },
    p.syncPaused && { id: 'paused', word: 'Paused', says: 'GitHub paused the sync for a while', tone: 'wait' },
    p.stale && { id: 'reload', word: 'Reload', says: 'A newer version is running: reload to use it', tone: 'accent' },
    !p.stale &&
      p.behind && { id: 'update', word: 'Update', says: 'A newer version is out', tone: 'accent', fix: 'machines' },
  ]
  return all.filter((t): t is Trouble => !!t)
}
