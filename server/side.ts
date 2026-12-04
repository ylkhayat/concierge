// A stack's agents work side by side, so none of them moves a PR's branch: each pushes its fix commits to a side branch,
// and Concierge lands them all at once, bottom first, when no agent in the stack is working (Land: actions.ts). Pure, so
// the page can use it too.

export const SIDE = 'concierge/fix/'
/** The side branch that holds an agent's fixes for a PR's branch until they land. */
export const sideOf = (head: string) => `${SIDE}${head}`

/** What a stacked PR's agent is told on every run. */
export const stackNote = (p: { head: string; stack?: { number: number }[] }) => !p.stack || p.stack.length < 2 ? '' : `

This PR is one of a stack of ${p.stack.length}, and other agents work on the PRs around it at the same time. So you work on this PR's own branch (${p.head}) only: never rebase, restack or force-push it or any other branch, and never touch the other PRs' branches. When you start, \`git fetch origin\` and continue from origin/${p.head} (a branch named concierge/fix/${p.head} is from before: if it exists, cherry-pick its commits that ${p.head} lacks first). Commit your fixes on top and push them to ${p.head} with a plain push (\`git push origin HEAD:refs/heads/${p.head}\`): it only adds commits, so it needs no go-ahead from me, push it yourself. If the push is refused because the branch moved, fetch, rebase only your new commits onto origin/${p.head} and push again. Concierge restacks the PRs above when it publishes, so don't do that yourself. If you leave commits unpushed for any reason, say so in your final message and make "Push N commits to ${p.head}" a next step, never leave them silent. A reply to a reviewer names the fix by what it does. A revise here doesn't stop at sorting the threads: in the same run, apply the fixes for the ones you classed as fix, commit and push them as above, and draft a reply on every open thread in your final message (replies wait for Publish). Still stop and ask when a thread needs a decision from me.`

/** A step that is only git plumbing on the PR's branch (push it, rebase it, restack): in a stack, Land does that. */
export const gitStep = (text: string) => /^\s*(?:\W*\s*)?(?:force[- ]push|push|re-?push|rebase|restack|re-?stack|cherry-pick)\b/i.test(text) && !/\b(?:repl(?:y|ies)|post|comment|review|description)\b/i.test(text)

/** A driven PR's step now (index.ts driveTick): what to start, or why it rests. runs: automatic runs since your last words. */
export type DriveStep = 'revise' | 'fix' | 'push' | 'ready' | 'yours' | 'busy' | 'done'
// stale: its last run is from before this drive began, so its "found nothing to do" (a Copilot run skimmed, an old round)
// isn't the last word: it gets one revise under the drive. sideOnly: all it asks is to push its fixes to its side branch,
// which a stack always allows: the drive says yes instead of waiting on you
export function driveStepOf(o: { busy: boolean; next?: string; asks: boolean; runs: number; cap: number; stale?: boolean; sideOnly?: boolean }): DriveStep {
  if (o.busy) return 'busy'
  if (o.next === 'publish') return 'ready'
  if (o.sideOnly && o.runs < o.cap) return 'push'
  if (o.next === 'read' && o.stale && !o.asks && o.runs < o.cap) return 'revise'
  if (o.asks || ['read', 'answer', 'crit', 'restart-crit'].includes(o.next ?? '')) return 'yours'
  // the cap stops automatic runs only: a PR with nothing left to run is finished, however many it took
  const run = o.next === 'run' || o.next === 'retry' || o.next === 'finalize' ? 'revise' : o.next === 'fix' ? 'fix' : undefined
  if (run) return o.runs >= o.cap ? 'yours' : run
  return 'done' // nothing waits on it: reviewers have the next move
}

export function demo() {
  const s = (o: Partial<Parameters<typeof driveStepOf>[0]>) => driveStepOf({ busy: false, asks: false, runs: 0, cap: 4, ...o })
  console.assert(s({ next: 'rerequest', runs: 4 }) === 'done', 'used up its runs, nothing left: finished, so Publish goes past it')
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
}
