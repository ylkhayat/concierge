// A stack's agents work side by side, so none of them moves a PR's branch: each pushes its fix commits to a side branch,
// and Concierge lands them all at once, bottom first, when no agent in the stack is working (Land: actions.ts). Pure, so
// the page can use it too.

export const SIDE = 'concierge/fix/'
/** The side branch that holds an agent's fixes for a PR's branch until they land. */
export const sideOf = (head: string) => `${SIDE}${head}`

/** What a stacked PR's agent is told on every run. */
export const stackNote = (p: { head: string; stack?: { number: number }[] }) => !p.stack || p.stack.length < 2 ? '' : `

This PR is one of a stack of ${p.stack.length}, and other agents work on the PRs around it at the same time. So you never push to this PR's branch (${p.head}) or any other, and never rebase, restack or force-push: that only confuses the others. When you start, \`git fetch origin\` and continue from origin/${sideOf(p.head)} if it exists (your earlier fixes, not landed yet), else from origin/${p.head} (a land rewrote it, with your earlier fixes in it). Commit your fixes on top, then push them only to the side branch: \`git push --force-with-lease origin HEAD:refs/heads/${sideOf(p.head)}\`, even if I said to push. Concierge lands every side branch onto its PR in one go, bottom first, once no agent in the stack is working. Never propose pushing, rebasing or restacking as a next step; say how many fix commits wait on the side branch instead. A reply to a reviewer names the fix by what it does, never by its sha: the sha changes when it lands. A revise here doesn't stop at sorting the threads: in the same run, apply the fixes for the ones you classed as fix, commit and push them to the side branch as above, and draft a reply on every open thread in your final message (nothing goes public before Land, so there is nothing to wait for). Still stop and ask when a thread needs a decision from me.`

/** A step that is only git plumbing on the PR's branch (push it, rebase it, restack): in a stack, Land does that. */
export const gitStep = (text: string) => /^\s*(?:\W*\s*)?(?:force[- ]push|push|re-?push|rebase|restack|re-?stack|cherry-pick)\b/i.test(text) && !/\b(?:repl(?:y|ies)|post|comment|review|description)\b/i.test(text)

/** A driven PR's step now (index.ts driveTick): what to start, or why it rests. runs: automatic runs since your last words. */
export type DriveStep = 'revise' | 'fix' | 'ready' | 'yours' | 'busy' | 'done'
// weak: the last run was on a fallback that skims (Copilot): its "found nothing to do" isn't taken as the last word, and
// the PR gets one proper revise instead of waiting on you
export function driveStepOf(o: { busy: boolean; next?: string; asks: boolean; runs: number; cap: number; weak?: boolean }): DriveStep {
  if (o.busy) return 'busy'
  if (o.next === 'publish') return 'ready'
  if (o.next === 'read' && o.weak && !o.asks && o.runs < o.cap) return 'revise'
  if (o.asks || ['read', 'answer', 'crit', 'restart-crit'].includes(o.next ?? '')) return 'yours'
  if (o.runs >= o.cap) return 'yours'
  if (o.next === 'run' || o.next === 'retry' || o.next === 'finalize') return 'revise'
  if (o.next === 'fix') return 'fix'
  return 'done' // nothing waits on it: reviewers have the next move
}

export function demo() {
  const s = (o: Partial<Parameters<typeof driveStepOf>[0]>) => driveStepOf({ busy: false, asks: false, runs: 0, cap: 4, ...o })
  console.assert(s({ busy: true, next: 'fix' }) === 'busy')
  console.assert(s({ next: 'run' }) === 'revise' && s({ next: 'retry' }) === 'revise')
  console.assert(s({ next: 'fix' }) === 'fix' && s({ next: 'fix', runs: 4 }) === 'yours')
  console.assert(s({ next: 'fix', asks: true }) === 'yours' && s({ next: 'read' }) === 'yours')
  console.assert(s({ next: 'publish', runs: 9 }) === 'ready' && s({}) === 'done')
  console.assert(s({ next: 'read', weak: true }) === 'revise' && s({ next: 'read' }) === 'yours')
  console.assert(sideOf('bims/10') === 'concierge/fix/bims/10')
  console.assert(gitStep('Push 20781618f0 to bims/10-meeting-tools (plain push)'))
  console.assert(gitStep('Rebase bims/22..24 onto the fix commit'))
  console.assert(!gitStep('Push and post the replies'))
  console.assert(!gitStep('Rename the helper'))
  console.assert(stackNote({ head: 'x' }) === '')
}
