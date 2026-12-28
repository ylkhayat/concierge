// The facts a row's button is made from, read once for every row: its pull request or ticket, the stack's others, and
// what keeps an agent from starting there now (verb.ts turns them into the button).
import { useMemo } from 'react'
import type { PrView, TicketView } from '../../../server/index.ts'
import { missingTitle } from '../../components/Missing.tsx'
import { useHeld } from '../../held.ts'
import { useSetup } from '../../setup.ts'
import { useView } from '../live.tsx'
import { RULES } from './useInbox.ts'
import { verbOf, type Of, type Verb } from './verb.ts'
import type { Item } from './waiting.ts'

export type Facts = { of: Of; verb: Verb }
export function useVerbs(focus?: string): (item: Item) => Facts {
  const { prs, tickets } = useView(undefined, focus),
    held = useHeld(),
    setup = useSetup()
  return useMemo(() => {
    const byPr = new Map<string, PrView>(prs?.map((p) => [p.id, p])),
      byTicket = new Map<string, TicketView>(tickets.map((t) => [t.id, t]))
    return (item) => {
      const pr = item.lead.kind === 'pr' ? byPr.get(item.lead.id) : undefined,
        ticket = item.lead.kind === 'ticket' ? byTicket.get(item.lead.id) : undefined,
        repo = pr?.repo ?? ticket?.repo
      const of: Of = {
        setup: item.kind === 'setup' ? setup?.find((s) => s.key === item.id) : undefined,
        pr,
        ticket,
        prs,
        members: item.members.flatMap((k) => (k.startsWith('pr:') ? (byPr.get(k.slice(3)) ?? []) : [])),
        group: ticket && RULES.ticketGroup(ticket),
        held: repo ? held[repo] : undefined,
        lacks: pr?.missing.length ? missingTitle(pr.missing) : undefined,
      }
      return { of, verb: verbOf(item, of) }
    }
  }, [prs, tickets, held, setup])
}
