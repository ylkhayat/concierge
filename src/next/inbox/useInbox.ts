// The inbox, read from the live lists (live.ts): the same PRs and tickets the old lists show (without the
// repositories that aren't on this machine, under the repository you focus on), ranked by waiting.ts. Every count of
// "what needs you" in the new shell comes from here, so the rail's badge, the tab's title and the list's heading agree.
import type { ExecView, PrView } from '../../lib.ts'
import { useAway } from '../../away.ts'
import { useLists } from '../../live.ts'
import { herePrs, hereTickets, NONE } from '../../App.tsx'
import { waiting } from '../../components/PrList.tsx'
import { groupOf } from '../../components/ExecList.tsx'
import { atWork, inboxOf, shippedToday, type Item, type Rules } from './waiting.ts'

/** The lists' own rules: what waits on you in Review (PrList), a ticket's group in Ship (ExecList). */
export const RULES: Rules = { waiting, ticketGroup: (t) => groupOf(t).id }

const under = <T extends { repo?: string }>(all: T[], focus?: string) => (focus ? all.filter((x) => x.repo === focus) : all)

/** The ranked inbox of the lists as given; undefined until both lists are in (never "nothing" while reading, and never
 *  the pull requests alone for a moment with the tickets arriving after them: the stream sends one, then the other). */
export function inboxFrom(prs: PrView[] | undefined, exec: ExecView | undefined, away: Set<string>, focus?: string): Item[] | undefined {
  if (!prs || !exec) return undefined
  return inboxOf(under(herePrs(prs, away), focus), under(hereTickets(exec.tickets, away), focus), RULES)
}

export function useInbox(focus?: string): Item[] | undefined {
  const away = useAway()
  return useLists((prs, exec) => inboxFrom(prs, exec, away, focus))
}

export type Counts = { known: boolean; needs: number; working: number; shipped: number }
/** The three numbers of the home pane; `needs` is the inbox's own length. */
export function useCounts(focus?: string): Counts {
  const away = useAway()
  return useLists((prs, exec) => {
    const p = under(herePrs(prs ?? NONE, away), focus), t = under(hereTickets(exec?.tickets ?? NONE, away), focus)
    return { known: !!prs && !!exec, needs: inboxFrom(prs, exec, away, focus)?.length ?? 0, working: atWork(p, t), shipped: shippedToday(p, t, Date.now()) }
  })
}
