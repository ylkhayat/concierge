// Machines asking to join from another Tailscale login (server/join.ts), for every place that shows one: Settings →
// Machines and the alert's row. One is let in only by who sees the same code on its screen, so the code and the words
// that confirm it are said here once.
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'

export type JoinAsk = { id: string; name: string; ip: string; login?: string; code: string; at: string }

/** The ones waiting. */
export const useJoins = (opts?: Parameters<typeof useApi<{ joins: JoinAsk[] }>>[1]) =>
  useApi<{ joins: JoinAsk[] }>('/machines/joins', opts)

export const decideJoin = (id: string, approve: boolean) =>
  api(`/machines/joins/${id}`, { approve }).then(() => refresh('/machines/joins'))

/** What the second press of Approve says. */
export const CODES_MATCH = 'Confirm: codes match'
