import { heldRebase } from './store.ts'
// The environment as facts: what GitHub, Linear, the ledgers and this machine say about a Work's members right now,
// in the shapes of contract.ts. Pure: the sync writes Pr and Ticket records, these functions only read them, so every
// rule here has a test (facts.test.ts). factsNow.ts is the one place that reads the live state into them.
//
//   prFact / ticketFact   one member as a fact
//   sigOf                 a fingerprint of everything an offer can depend on: it moves, the epoch moves
//   changed               what happened between two readings, in plain sentences (what a re-plan is told)
import { createHash } from 'node:crypto'
import { prKey, ticketKey, type Facts, type PrFact, type TicketFact } from './contract.ts'
import type { Ticket } from './linear.ts'
import type { Pr } from './store.ts'

/** What a PR's fact needs that its record doesn't hold: the ledgers, this machine, its repository, its neighbours. */
export type PrEnv = {
  fixes: number // pending fixes in the ledger (fixes.ts pendingFor)
  drafts: number // drafted replies not posted (replies.ts draftsFor)
  checkedOut: boolean // its repository is on this machine
  defaultBranch: string // its repository's default branch
  busy: boolean // an agent or an action of Concierge's is at work on it
  isAdr: boolean // isAdrPr(p), or a better answer when the caller has one
  tree: boolean // two PRs on one base in its line (actions.ts isTree(treeOf(p))): it needs the other PRs, so the caller says
}

const CI = { success: 'green', failure: 'red', pending: 'pending' } as const

export function prFact(p: Pr, env: PrEnv): PrFact {
  // checks read for another head say nothing about this one: none until the next sync reads them
  const ci = p.ci && (!p.ci.sha || !p.headSha || p.ci.sha === p.headSha) ? p.ci : undefined
  return {
    key: prKey(p.repo, p.number),
    repo: p.repo,
    number: p.number,
    title: p.title,
    mine: !!p.mine,
    state: p.merged ? 'merged' : p.closed ? 'closed' : 'open',
    draft: !!p.draft,
    head: p.headSha,
    base: p.base,
    baseIsDefault: p.base === env.defaultBranch,
    behind: !!p.behindBase,
    ...(heldRebase(p) && { rebased: true }),
    mergeable: p.mergeable ?? 'UNKNOWN',
    ci: ci ? CI[ci.state] : 'none',
    ...(ci?.sig && { ciSig: ci.sig }),
    ...(ci?.failing?.length && { ciFailing: ci.failing }),
    review:
      p.reviewDecision === 'APPROVED' ? 'approved' : p.reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : 'none',
    waiting: p.awaiting ?? p.unresolved ?? 0,
    ...(p.feedbackAt && { feedbackAt: p.feedbackAt }),
    fixes: env.fixes,
    drafts: env.drafts,
    stacked: (p.stack?.length ?? 0) > 1,
    unlinked: !!p.unlinked,
    tree: env.tree,
    checkedOut: env.checkedOut,
    adr: env.isAdr,
    busy: env.busy,
  }
}

/**
 * Is this an ADR pull request (a decision, not a build)? By its title: the conventional-commit scope `docs(adr): …`,
 * or an ADR's number ("ADR-0080", "ADR 12") in a title that isn't typed as something else: `feat: retries (ADR-0080)`
 * is the build that follows the decision, `docs: ADR-0080 retries` and `ADR-0080: retries` are the decision.
 * ponytail: the title only. A Pr record keeps how many files changed, not which, so "only files under docs/adr" can't
 * be asked here; an ADR PR titled without either form reads as a build. Keep the changed paths on the record (one more
 * field in the sync) when that happens.
 */
export function isAdrPr(p: Pick<Pr, 'title'>): boolean {
  const numbered = /\bADR[- ]?\d+/i.test(p.title),
    typed = /^\s*(\w+)(?:\(([^)]*)\))?!?:/.exec(p.title)
  if (!typed) return numbered
  return /\badrs?\b/i.test(typed[2] ?? '') || (typed[1].toLowerCase() === 'docs' && numbered)
}

const TICKET: Record<string, TicketFact['state']> = {
  started: 'started',
  completed: 'done',
  canceled: 'cancelled',
  duplicate: 'cancelled',
}
/** A ticket by Linear's state type (linear.ts bucketOf reads the same field): triage, backlog and unstarted are all "not begun". */
export const ticketFact = (t: Pick<Ticket, 'id' | 'title' | 'stateType'>): TicketFact => ({
  key: ticketKey(t.id),
  id: t.id,
  title: t.title,
  state: TICKET[t.stateType] ?? 'todo',
})

/**
 * The fingerprint of what an offer can depend on, and nothing else: a title edit, an agent starting (busy) or a clone
 * arriving (checkedOut) changes no offer, so none of them makes the old one stale. Members sorted by key: the order
 * they are listed in is not a fact.
 */
export function sigOf(f: Facts): string {
  const by = <T extends { key: string }>(l: T[]) => [...l].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const prs = by(f.prs).map((p) => [
    p.key,
    p.state,
    p.draft,
    p.head,
    p.base,
    p.behind,
    p.mergeable,
    p.ci,
    p.ciSig ?? '',
    p.review,
    p.waiting,
    p.feedbackAt ?? '',
    p.fixes,
    p.drafts,
    !!p.rebased,
    p.unlinked,
    p.tree,
  ])
  const tickets = by(f.tickets).map((t) => [t.key, t.state])
  return createHash('sha1')
    .update(JSON.stringify([prs, tickets]))
    .digest('hex')
    .slice(0, 12)
}

export type Change = {
  key: string
  kind:
    | 'push'
    | 'feedback'
    | 'ci-red'
    | 'ci-green'
    | 'conflict'
    | 'conflict-gone'
    | 'behind'
    | 'merged'
    | 'closed'
    | 'approved'
    | 'changes-requested'
    | 'ticket-done'
    | 'ticket-cancelled'
    | 'fixes'
    | 'drafts'
  text: string
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`

/**
 * What happened between two readings: one entry per fact that moved, each a sentence a person (or the agent being
 * re-run) can read. A member in only one of the readings says nothing: joining a Work is not something that happened
 * to it. A PR that was merged or closed says only that: what else moved on it no longer matters.
 */
export function changed(before: Facts, after: Facts): Change[] {
  const out: Change[] = []
  const was = new Map(before.prs.map((p) => [p.key, p]))
  for (const p of after.prs) {
    const b = was.get(p.key)
    if (!b) continue
    const name = `#${p.number}${p.adr ? ' (the ADR)' : ''}`,
      add = (kind: Change['kind'], text: string) => out.push({ key: p.key, kind, text })
    if (b.state !== p.state && p.state !== 'open') {
      add(
        p.state,
        p.state === 'merged' ? `${name} was merged into ${p.base}` : `${name} was closed without being merged`,
      )
      continue
    }
    if (b.head !== p.head) add('push', `${name} has a new head (${p.head.slice(0, 7)})`)
    const more = p.waiting - b.waiting
    if (more > 0) add('feedback', `${name} got ${n(more, 'new comment')}`)
    else if ((p.feedbackAt ?? '') > (b.feedbackAt ?? '')) add('feedback', `${name} got new feedback`)
    // red: newly, or another red (a re-run that failed again, a new head's failure). The same red read twice is no news
    if (p.ci === 'red' && (b.ci !== 'red' || b.ciSig !== p.ciSig))
      add(
        'ci-red',
        `CI ${b.ci === 'red' ? 'failed again' : 'turned red'} on ${name}${p.ciFailing?.length ? `: ${p.ciFailing.join(', ')}` : ''}`,
      )
    if (p.ci === 'green' && b.ci !== 'green') add('ci-green', `CI is green on ${name}`)
    // UNKNOWN is GitHub still working it out, between two answers: neither a conflict nor the end of one
    if (p.mergeable === 'CONFLICTING' && b.mergeable !== 'CONFLICTING')
      add('conflict', `${name} now conflicts with its base`)
    if (p.mergeable === 'MERGEABLE' && b.mergeable === 'CONFLICTING')
      add('conflict-gone', `${name} no longer conflicts with its base`)
    if (p.behind && !b.behind) add('behind', `${name} is behind its base (${p.base} moved)`)
    if (p.review !== b.review && p.review === 'approved') add('approved', `${name} was approved`)
    if (p.review !== b.review && p.review === 'changes') add('changes-requested', `Changes were requested on ${name}`)
    if (p.fixes !== b.fixes)
      add(
        'fixes',
        p.fixes
          ? `${name} has ${n(p.fixes, 'fix', 'fixes')} waiting for Publish`
          : `${name}'s fixes are no longer waiting for Publish`,
      )
    if (p.drafts !== b.drafts)
      add(
        'drafts',
        p.drafts
          ? `${name} has ${n(p.drafts, 'drafted reply', 'drafted replies')} not posted yet`
          : `${name} has no drafted replies left to post`,
      )
  }
  const had = new Map(before.tickets.map((t) => [t.key, t]))
  for (const t of after.tickets) {
    const b = had.get(t.key)
    if (!b || b.state === t.state) continue
    if (t.state === 'done') out.push({ key: t.key, kind: 'ticket-done', text: `${t.id} is done in Linear` })
    if (t.state === 'cancelled')
      out.push({ key: t.key, kind: 'ticket-cancelled', text: `${t.id} was cancelled in Linear` })
  }
  return out
}
