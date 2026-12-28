// The words of the Inbox that only its page says. What it holds, in what order and under which heading is
// shared/inbox.ts, which the server counts with too; how many is a signal (shared/signals.ts), never counted here.
import { formatDistanceStrict } from 'date-fns'
import type { Away, Item } from '../../../shared/inbox.ts'
import type { Next } from '../../../shared/signals.ts'
import type { GroupName } from '../../../shared/workState.ts'

export * from '../../../shared/inbox.ts'

const dots = (parts: (string | false)[]) => parts.filter(Boolean).join(' · ')
const oldest = (items: Item[]) => items.toSorted((a, b) => a.at.localeCompare(b.at))[0]
/** The words at the end of a closed heading: what comes of it next. Nothing where nothing is worth saying. */
export function hintOf(group: GroupName, items: Item[], now: number, next?: Pick<Next, 'ref' | 'why'>): string {
  if (group === 'Working') return next ? `next is likely ${next.ref}: ${next.why}` : ''
  if (group === 'With reviewers') {
    const o = oldest(items)
    return o ? `the oldest for ${formatDistanceStrict(new Date(o.at), now)}: ${o.ref}` : ''
  }
  const approved = items.filter((i) => i.state.state === 'approved').length
  return approved ? `${approved} approved, to merge on GitHub` : ''
}

/** "Set aside 2 · Snoozed 1", for the foot of the list; empty when nothing is away. */
export const awaySays = (items: Item[]) => {
  const k = (how: Away['how']) => items.filter((i) => i.away?.how === how).length
  return dots([!!k('aside') && `Set aside ${k('aside')}`, !!k('snoozed') && `Snoozed ${k('snoozed')}`])
}
