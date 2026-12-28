// Machines asking to join from another Tailscale login (server/join.ts), for every place that shows one: Settings →
// Machines and the Inbox's Setup. One is let in only by who sees the same code on its screen, so nothing
// lets one in without the second press (codes.ts).
import { api } from '../lib.ts'
import type { JoinAsk } from '../../shared/setup.ts'
import { refresh, useApi } from '../query.ts'

/** The ones waiting. */
export const useJoins = (opts?: Parameters<typeof useApi<{ joins: JoinAsk[] }>>[1]) =>
  useApi<{ joins: JoinAsk[] }>('/machines/joins', opts)

export const decideJoin = (id: string, approve: boolean) =>
  api(`/machines/joins/${id}`, { approve }).then(() => refresh('/machines/joins'))
