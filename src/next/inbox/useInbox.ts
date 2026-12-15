// The inbox, read from the live lists (live.ts): the same PRs and tickets the old lists show (without the
// repositories that aren't on this machine, under the repository you focus on), ranked by waiting.ts. Every count of
// "what needs you" in the new shell comes from here, so the rail's badge, the tab's title and the list's heading agree.
import type { ExecView, PrView } from '../../lib.ts'
import { useAway } from '../../away.ts'
import { useEffect } from 'react'
import { useApi } from '../../query.ts'
import { useLists } from '../../live.ts'
import { herePrs, hereTickets, NONE } from '../../App.tsx'
import { waiting } from '../../components/PrList.tsx'
import { groupOf } from '../../components/ExecList.tsx'
import { inboxOf, needsYou, shippedToday, type Item, type Rules } from './waiting.ts'

/** The lists' own rules: what waits on you in Review (PrList), a ticket's group in Ship (ExecList). */
export const RULES: Rules = { waiting, ticketGroup: (t) => groupOf(t).id }

const under = <T extends { repo?: string }>(all: T[], focus?: string) =>
  focus ? all.filter((x) => x.repo === focus) : all

/** The ranked inbox of the lists as given; undefined until both lists are in (never "nothing" while reading, and never
 *  the pull requests alone for a moment with the tickets arriving after them: the stream sends one, then the other). */
export function inboxFrom(
  prs: PrView[] | undefined,
  exec: ExecView | undefined,
  away: Set<string>,
  focus?: string,
): Item[] | undefined {
  if (!prs || !exec) return undefined
  return inboxOf(under(herePrs(prs, away), focus), under(hereTickets(exec.tickets, away), focus), RULES)
}

export function useInbox(focus?: string): Item[] | undefined {
  const away = useAway()
  return useLists((prs, exec) => inboxFrom(prs, exec, away, focus))
}

/** Agents at work, as the Agents page counts them (its /running read: the runs not done). That read is kept in step with
 *  the lists: when what the lists say is busy changes, it is read again, so the page and the line never differ for long. */
function useWorking(focus?: string): number | undefined {
  const away = useAway()
  const busy = useLists(
    (prs, exec) =>
      under(herePrs(prs ?? NONE, away), focus).filter(
        (p) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting',
      ).length + under(hereTickets(exec?.tickets ?? NONE, away), focus).filter((t) => t.busy).length,
  )
  const q = useApi<{ runs: { state: string }[] }>('/running')
  const { refetch, data } = q
  useEffect(() => {
    if (data) void refetch()
  }, [busy]) // eslint-disable-line react-hooks/exhaustive-deps
  return data ? data.runs.filter((r) => r.state !== 'done').length : undefined
}

export type Counts = { known: boolean; needs: number; working: number; workingKnown: boolean; shipped: number }
/** The numbers of the shell: `needs` is the inbox's "Needs you" (not "Up next"); `working` is the Agents page's. */
export function useCounts(focus?: string): Counts {
  const away = useAway()
  const working = useWorking(focus)
  return useLists((prs, exec) => {
    const p = under(herePrs(prs ?? NONE, away), focus),
      t = under(hereTickets(exec?.tickets ?? NONE, away), focus)
    return {
      known: !!prs && !!exec,
      needs: needsOf(inboxFrom(prs, exec, away, focus)),
      working: working ?? 0,
      workingKnown: working !== undefined,
      shipped: shippedToday(p, t, Date.now()),
    }
  })
}
/** How many of the items need you now. */
export const needsOf = (items?: Item[]) => (items ? needsYou(items).length : 0)
