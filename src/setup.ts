// What is wrong with Concierge itself (shared/setup.ts), for the pages: the rows of Setup, read again when the server
// says one started or ended, and the way to where each is put right.
import { useMemo } from 'react'
import type { ConditionsView } from '../server/app/signals.ts'
import type { SetupItem } from '../shared/setup.ts'
import { useBasic } from './level.ts'
import { toLevel } from './next/kit/LevelSwitch.tsx'
import { useApi } from './query.ts'
import { SETTINGS_SUB } from './settingsIndex.ts'

export const useConditions = () => useApi<ConditionsView>('/conditions')
/** What Setup lists; undefined while it is read (an error reads as nothing, so the work never waits on it). */
export function useSetup(): (SetupItem & { advanced?: boolean })[] | undefined {
  const { data, error } = useConditions(),
    basic = useBasic(),
    all = data?.setup ?? (error ? NONE : undefined)
  // Basic keeps the day's budget on Spend, and has no Machines: that page takes Advanced first (LevelSwitch.tsx)
  return useMemo(
    () =>
      basic
        ? all?.map((s) => ({ ...s, page: s.page === 'limits' ? 'spend' : s.page, advanced: s.page === 'machines' }))
        : all,
    [all, basic],
  )
}
const NONE: SetupItem[] = []

/** Settings, Machines, from anywhere: a page of Advanced, so that level first (saved: Settings reads it as it opens). */
export async function openMachines(basic: boolean) {
  if (basic) await toLevel('advanced')
  dispatchEvent(new CustomEvent('concierge:settings', { detail: { page: 'machines' } }))
}
/** The same from the phone, whose app has no Settings: in the desktop's. */
export async function openSetupOnPhone(s: SetupItem & { advanced?: boolean }) {
  if (s.advanced) await toLevel('advanced')
  location.assign(`/?desktop=1&settings=${s.page}${s.join ? '&sub=access' : ''}`)
}
/** Opens the page of Settings where it is put right (a machine that asks: the tab with who may open Concierge). */
export async function openSetup(s: SetupItem & { advanced?: boolean }) {
  if (s.advanced) await toLevel('advanced') // (saved first: Settings reads the level again as it opens)
  dispatchEvent(new CustomEvent('concierge:settings', { detail: { page: s.page, from: 'the Inbox' } }))
  if (!s.join) return
  const u = new URL(location.href)
  u.searchParams.set('sub', 'access')
  history.replaceState(history.state, '', u)
  dispatchEvent(new Event(SETTINGS_SUB))
}
