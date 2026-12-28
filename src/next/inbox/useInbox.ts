// The inbox, read from the live lists (live.ts): the same PRs and tickets the old lists show (without the
// repositories that aren't on this machine, under the repository you focus on), as shared/inbox.ts sorts them. The rows
// only: how many there are is a signal (src/signals.ts), counted from the same file on the server.
import type { ExecView, PrView } from '../../lib.ts'
import { useAway } from '../../away.ts'
import { useLists } from '../../live.ts'
import { herePrs, hereTickets } from '../live.tsx'
import { byPress, entriesOf, ticketGroupOf, isYours, unitsOf, type Entry, type Item, type Rules } from './waiting.ts'

/** The lists' own rule: a ticket's group (ExecList says it by the same). */
export const RULES: Rules = { ticketGroup: ticketGroupOf }

const under = <T extends { repo?: string }>(all: T[], focus?: string) =>
  focus ? all.filter((x) => x.repo === focus) : all

/** Every entry of the lists as given; undefined until both lists are in (never "nothing" while reading, and never
 *  the pull requests alone for a moment with the tickets arriving after them: the stream sends one, then the other). */
const entriesFrom = (prs: PrView[] | undefined, exec: ExecView | undefined, away: Set<string>, focus?: string) =>
  prs && exec
    ? entriesOf(under(herePrs(prs, away), focus), under(hereTickets(exec.tickets, away), focus), RULES)
    : undefined
/** The rows of the Inbox. */
export const inboxFrom = (...of: Parameters<typeof entriesFrom>): Item[] | undefined => {
  const all = entriesFrom(...of)
  return all && unitsOf(all)
}
export function useItems(focus?: string): Item[] | undefined {
  const away = useAway()
  return useLists((prs, exec) => inboxFrom(prs, exec, away, focus))
}

/** What needs you, one entry for each pull request and ticket (the Agents page joins its runs to them by key). */
export function useInbox(focus?: string): Entry[] | undefined {
  const away = useAway()
  return useLists((prs, exec) =>
    entriesFrom(prs, exec, away, focus)
      ?.filter((e) => isYours(e) && !e.away)
      .sort(byPress),
  )
}
