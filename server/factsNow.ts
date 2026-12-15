// The live state read into facts (facts.ts holds every rule; this file only gathers what they need). Read, never
// write, and nothing here waits: it is called on hot paths.
import { busy, isTree, treeOf } from './actions.ts'
import type { Facts } from './contract.ts'
import { isAdrPr, prFact, ticketFact } from './facts.ts'
import { pendingFor } from './fixes.ts'
import { trunkOf } from './github.ts'
import { knownTicket } from './linear.ts'
import { draftsFor } from './replies.ts'
import { checkedOut } from './setup.ts'
import { state, type Pr } from './store.ts'

/**
 * A repository's default branch, without a wait: GitHub's answer once it has been asked (github.ts trunkOf, which
 * asks when it hasn't), else the branch its codebase map follows. Until either is known: a base that no tracked open PR
 * of the repository has as its head branch is taken as the default (a base that is one, is a PR's branch).
 */
const trunk = (p: Pr) =>
  trunkOf(p.repo) ??
  state.base[p.repo]?.branch ??
  (Object.values(state.prs).some((x) => x.repo === p.repo && !x.closed && x.head === p.base) ? '' : p.base)

/** The facts of these members (`pr:owner/repo#12`, `ticket:AB-1`) as things are now. One not known here is left out.
 *  ponytail: a ticket is found while it is on your Linear list or kept in state.ticketRefs; a GitHub issue worked as
 *  a ticket (issues.ts) is not, so it has no fact yet. Give this the board's own list when a Work needs those. */
export function factsFor(keys: string[]): Facts {
  const f: Facts = { prs: [], tickets: [] }
  for (const k of keys) {
    if (k.startsWith('pr:')) {
      const p = state.prs[k.slice(3)]
      if (p)
        f.prs.push(
          prFact(p, {
            fixes: pendingFor(state.fixes, p.id).length,
            drafts: draftsFor(state.replies, p.id).length,
            checkedOut: checkedOut(p.repo),
            defaultBranch: trunk(p),
            busy: busy(p),
            isAdr: isAdrPr(p),
            tree: !!p.mine && isTree(treeOf(p)), // as straighten-stack's applies asks it
          }),
        )
    } else if (k.startsWith('ticket:')) {
      const t = knownTicket(k.slice(7)) ?? state.ticketRefs?.[k.slice(7)]
      if (t) f.tickets.push(ticketFact(t))
    }
  }
  return f
}
