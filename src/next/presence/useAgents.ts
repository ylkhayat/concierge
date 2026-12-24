// Presence in the app (dev/overhaul/presence.md): whether it is on, and what the shell needs of the agents. It reads the
// front desk's ledger the chat box already keeps fresh (dock/useDesk.ts): one read, more readers.
import { param } from '../../lib.ts'
import { useApi } from '../../query.ts'
import type { FrontDesk } from '../../../shared/frontDesk.ts'
import { rowsOf, summaryOf } from './agentRows.ts'

let on: boolean | undefined
/** Off unless asked for: in the address (?presence=on) or kept (localStorage presence = on). Read once a page. */
export function presenceOn(): boolean {
  if (on !== undefined) return on
  try {
    on = (param('presence') ?? localStorage.getItem('presence')) === 'on'
  } catch {
    on = param('presence') === 'on'
  }
  return on
}

/** How many agents wait for you: the number the Agents place wears. 0 while presence is off. */
export function useAgentsNeed(): number {
  const q = useApi<FrontDesk>('/frontdesk', { retry: false, enabled: presenceOn() })
  return q.data && Array.isArray(q.data.ledger) ? summaryOf(rowsOf(q.data.ledger)).needs : 0
}
