// A stack's agents work side by side, so none of them moves a PR's branch: each pushes its fix commits to a side branch,
// and Concierge lands them all at once, bottom first, when no agent in the stack is working (Land: actions.ts). Pure, so
// the page can use it too.

import type { Pr } from './store.ts'

export const SIDE = 'concierge/fix/'
/** The side branch that holds an agent's fixes for a PR's branch until they land. */
export const sideOf = (head: string) => `${SIDE}${head}`
// a PR's fixes waiting for Publish, kept in the clone and never pushed by an agent: every worktree of the clone sees it, and
// Publish's land takes them all in one coordinated push, bottom first (actions.ts landStack)
export const FIX_REF = 'refs/concierge/fix/'
/** Where `concierge-wt submit` marks (worktree/sync.ts): <one name per worktree taken>/<head>, so two fixes made for one
 *  PR are two marks, and neither takes the other's place. */
export const SUBMITTED = 'refs/concierge/submitted/'
/** The branch a mark is for, of either kind. */
export const headOf = (ref: string) =>
  ref.startsWith(SUBMITTED) ? ref.slice(SUBMITTED.length).replace(/^[^/]*\//, '') : ref.slice(FIX_REF.length)

/** What a stacked PR's agent is told on every run. */
export const stackNote = (p: { head: string; stack?: { number: number }[] }) =>
  !p.stack || p.stack.length < 2
    ? ''
    : `

This PR is one of a stack of ${p.stack.length}, and other agents work on the PRs around it at the same time. Nobody pushes a stack's branches alone: Concierge pushes the whole stack together when the person presses Publish, bottom first, in one push. So: \`git fetch origin\`, work in your worktree from origin/${p.head} (a branch named concierge/fix/${p.head} is from before: if it exists, cherry-pick its commits that ${p.head} lacks first), commit your fixes on top, and after each commit hand them to Publish with \`concierge-wt submit\`, in that worktree. Never push (a push to a PR branch is refused), never rebase, restack or force-push, and never touch the other PRs' branches. Always a rebase, never a merge commit, and never ask me how to push, merge or rebase: Publish does that. In your final message say how many commits wait on ${p.head} for Publish. A reply to a reviewer names the fix by what it does. A revise here doesn't stop at sorting the threads: in the same run, apply the fixes for the ones you classed as fix, commit and mark them as above, and draft a reply on every open thread in your final message (replies wait for Publish). Still stop and ask when a thread needs a decision from me.`
export const gitStep = (text: string) =>
  /^\s*(?:\W*\s*)?(?:force[- ]push|push|re-?push|rebase|restack|re-?stack|cherry-pick)\b/i.test(text) &&
  !/\b(?:repl(?:y|ies)|post|comment|review|description)\b/i.test(text)

/** A driven PR's step now (index.ts driveTick): what to start, or why it rests. runs: automatic runs since your last words. */
// in a stack, any step about how a branch moves (push, rebase, restack, "allow the push of …"): Publish's land does that,
// always by rebase, never a merge commit; the person is never asked. Replies and descriptions aren't git steps
export const gitAsk = (text: string) =>
  gitStep(text) ||
  (/\b(?:push(?:es|ed|ing)?|rebas(?:e|ed|ing)|restack(?:ed|ing)?|force[- ]push|cherry-pick|merge commit)\b/i.test(
    text,
  ) &&
    !/\b(?:repl(?:y|ies)|post|comment|description)\b/i.test(text))
export type DriveStep = 'revise' | 'fix' | 'push' | 'ready' | 'yours' | 'busy' | 'done'
// stale: its last run is from before this drive began, so its "found nothing to do" (a Copilot run skimmed, an old round)
// isn't the last word: it gets one revise under the drive. sideOnly: all it asks is to push its fixes to its side branch,
// which a stack always allows: the drive says yes instead of waiting on you
/** Whether the stack's agent's word on a PR is still its state: nothing the PR did on its own came after it (a run of its
 *  own that is going or ended since, a push or a land that moved its head). Either way the latest wins, the stack's or the PR's. */
export const stackWordHolds = (p: Pick<Pr, 'byStack' | 'job' | 'headSha' | 'feedbackAt'>) =>
  !!p.byStack &&
  p.job?.state !== 'running' &&
  p.job?.state !== 'queued' &&
  p.byStack.at > (p.feedbackAt ?? '') && // a review or comment since the stack's word: it no longer says where the PR is
  p.byStack.at > (p.job?.endedAt ?? '') &&
  (!p.byStack.head || p.byStack.head === p.headSha)

export function driveStepOf(o: {
  busy: boolean
  next?: string
  asks: boolean
  runs: number
  cap: number
  stale?: boolean
  sideOnly?: boolean
}): DriveStep {
  if (o.busy) return 'busy'
  if (o.next === 'publish') return 'ready'
  if (o.sideOnly && o.runs < o.cap) return 'push'
  if (o.next === 'read' && o.stale && !o.asks && o.runs < o.cap) return 'revise'
  if (o.asks || ['read', 'answer', 'crit', 'restart-crit', 'fix-ci'].includes(o.next ?? '')) return 'yours'
  // the cap stops automatic runs only: a PR with nothing left to run is finished, however many it took
  const run =
    o.next === 'run' || o.next === 'retry' || o.next === 'finalize' ? 'revise' : o.next === 'fix' ? 'fix' : undefined
  if (run) return o.runs >= o.cap ? 'yours' : run
  return 'done' // nothing waits on it: reviewers have the next move
}

export function demo() {
  const s = (o: Partial<Parameters<typeof driveStepOf>[0]>) =>
    driveStepOf({ busy: false, asks: false, runs: 0, cap: 4, ...o })
  console.assert(
    s({ next: 'rerequest', runs: 4 }) === 'done',
    'used up its runs, nothing left: finished, so Publish goes past it',
  )
  console.assert(s({ next: 'fix', runs: 4 }) === 'yours', 'used up its runs with a fix to go: yours')
  console.assert(s({ busy: true, next: 'fix' }) === 'busy')
  console.assert(s({ next: 'run' }) === 'revise' && s({ next: 'retry' }) === 'revise')
  console.assert(s({ next: 'fix' }) === 'fix' && s({ next: 'fix', runs: 4 }) === 'yours')
  console.assert(s({ next: 'fix', asks: true }) === 'yours' && s({ next: 'read' }) === 'yours')
  console.assert(s({ next: 'publish', runs: 9 }) === 'ready' && s({}) === 'done')
  console.assert(s({ next: 'read', stale: true }) === 'revise' && s({ next: 'read' }) === 'yours')
  console.assert(s({ next: 'answer', sideOnly: true }) === 'push' && s({ next: 'answer' }) === 'yours')
  console.assert(sideOf('bims/10') === 'concierge/fix/bims/10')
  console.assert(!stackNote({ head: 'b', stack: [{ number: 1 }, { number: 2 }] }).includes('--force-with-lease'))
  console.assert(gitStep('Push 20781618f0 to bims/10-meeting-tools (plain push)'))
  console.assert(gitStep('Rebase bims/22..24 onto the fix commit'))
  console.assert(!gitStep('Push and post the replies'))
  console.assert(!gitStep('Rename the helper'))
  console.assert(stackNote({ head: 'x' }) === '')
  console.assert(
    gitAsk('Allow the plain push of 084b488abb to bims/08-calls') && gitAsk('Merge or rebase the fix into #5867?'),
  )
  console.assert(!gitAsk('Post the drafted reply on the push thread') && !gitAsk('Merge erasure handoff'))
}
/** A stack run that ended "done" but never said `STACK done` or `STACK needs you`: it stopped mid-work (Codex ends its
 * turn while helpers' work is still owed). Unfinished, like one that failed: the page offers Continue. */
export const stackEndedEarly = (
  r: { role?: string; state: string; summary?: string; helpers?: unknown[] } | undefined,
) =>
  !!r &&
  r.role === 'stack' &&
  r.state === 'done' &&
  !r.helpers?.length &&
  !/^\W*STACK (done|needs you)\b/m.test(r.summary ?? '')
