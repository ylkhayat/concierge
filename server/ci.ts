// What a head commit's checks say, read from each check itself, not from GitHub's rollup: the rollup counts a check
// that was cancelled (its run replaced by a newer one for the same head) as a failure, and keeps a re-run's old
// failure next to its new pass. Pure, so every case has a test (ci.test.ts).

export type Check =
  | {
      __typename: 'CheckRun'
      name: string
      status?: string | null
      conclusion?: string | null
      startedAt?: string | null
    }
  | { __typename: 'StatusContext'; context: string; state: string; createdAt?: string | null }
export type Ci = {
  sha: string
  state: 'success' | 'failure' | 'pending'
  failing?: string[] // the checks whose latest run failed, by name
  sig?: string // which failure this is: the failing checks and when each ran. A re-run that fails again is another one
}

const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED', 'ERROR'])
const IGNORED = new Set(['CANCELLED', 'SKIPPED', 'NEUTRAL', 'STALE']) // replaced, not run, or no verdict: never red

/**
 * `gate`: the check a repository decides with ("CI passed"), when it has one (config ciGate). Present, its own latest
 * verdict is the answer: a check it doesn't wait on (an autofix that fails by design) never turns the PR red. Absent
 * (an older run, a repo without one), every check counts.
 */
export function ciOf(sha: string, checks: Check[], gate?: string): Ci | undefined {
  if (gate) {
    const mine = checks.filter((c) => (c.__typename === 'CheckRun' ? c.name : c.context) === gate)
    if (mine.length) {
      const r = ciOf(sha, mine)
      // red at the gate: which checks under it failed is what a fix needs to read (the gate's own name says nothing)
      if (r?.state === 'failure') {
        const all = ciOf(sha, checks)
        return {
          ...r,
          failing: (all?.failing ?? []).filter((n) => n !== gate).length
            ? all!.failing!.filter((n) => n !== gate)
            : r.failing,
        }
      }
      return r
    }
  }
  // the latest run of each check by name: a re-run replaces the run it repeats
  const latest = new Map<string, { at: string; verdict: 'ok' | 'fail' | 'running' | 'none' }>()
  for (const c of checks) {
    const name = c.__typename === 'CheckRun' ? c.name : c.context
    const at = (c.__typename === 'CheckRun' ? c.startedAt : c.createdAt) ?? ''
    const verdict =
      c.__typename === 'CheckRun'
        ? c.status && c.status !== 'COMPLETED'
          ? 'running'
          : !c.conclusion
            ? 'running'
            : IGNORED.has(c.conclusion)
              ? 'none'
              : FAILED.has(c.conclusion)
                ? 'fail'
                : 'ok'
        : c.state === 'PENDING' || c.state === 'EXPECTED'
          ? 'running'
          : FAILED.has(c.state)
            ? 'fail'
            : 'ok'
    const had = latest.get(name)
    // a cancelled run never replaces a real verdict at the same time or later: it says nothing about the code
    if (!had || at > had.at || (at === had.at && had.verdict === 'none')) {
      if (verdict !== 'none' || !had) latest.set(name, { at, verdict })
    }
  }
  const all = [...latest.entries()].filter(([, v]) => v.verdict !== 'none')
  if (!all.length) return checks.length ? { sha, state: 'pending' } : undefined
  const failing = all.filter(([, v]) => v.verdict === 'fail').sort(([a], [b]) => a.localeCompare(b))
  if (failing.length)
    return {
      sha,
      state: 'failure',
      failing: failing.map(([n]) => n),
      sig: `${sha}|${failing.map(([n, v]) => `${n}@${v.at}`).join(',')}`,
    }
  return { sha, state: all.some(([, v]) => v.verdict === 'running') ? 'pending' : 'success' }
}

/**
 * What an agent is asked to fix red CI: the failing checks by name, and that its fix goes into the ledger (a marked
 * commit, never a push), so the PR turns ready-to-publish and stays that way across syncs until Publish lands it.
 * A stack's reds go to its one pass in one message (a failure inherited from a PR below is fixed there, once).
 */
export function ciAsk(
  repo: string,
  reds: { number: number; head: string; failing?: string[]; again?: boolean }[],
  stacked: boolean,
): string {
  const list = reds
    .map(
      (r) =>
        `- #${r.number} (${r.head}): ${r.failing?.length ? r.failing.join(', ') : 'see its checks'}${r.again ? ' (asked before, still the same red)' : ''}`,
    )
    .join('\n')
  // the same red asked again: what was done didn't make it green, so a report that nothing changed is no answer
  const again = reds.some((r) => r.again)
    ? 'You were asked about the same red before and it is still red: what was done (a re-run, a hand-off, "nothing to fix here") did not work. Don\'t repeat that report: go to the cause and fix it. '
    : ''
  return (
    again +
    `CI fails on ${reds.length === 1 ? `#${reds[0].number}` : `${reds.length} PRs`} (the failing checks, by name):\n${list}\n\n` +
    `For each: read the failing checks (gh pr checks <n> -R ${repo}; gh run view <run id> --log-failed -R ${repo}) and find the cause. ` +
    (stacked
      ? 'A failure a PR inherits from a PR below it is fixed once, on the PR where it starts, and named for each PR it reaches. '
      : '') +
    'A real failure: fix it with the smallest change on the PR it belongs to as it is now (`wt=$(concierge-wt origin/<branch>)`, change, commit, ' +
    '`git update-ref refs/concierge/fix/<branch> HEAD`, `concierge-wt done "$wt"`), so Publish lands it. ' +
    // #6042: develop broke after a merge, and the agent said "nothing to fix on this PR", handed it to another PR's agent
    // (who never did it) and re-said that on every click. The goal is green CI on the PR, wherever the cause lives
    'The goal is green CI on the PR. "Not caused by this PR" is never an answer on its own. A failure in code the PR doesn\'t touch was inherited: ' +
    'check whether the base branch fails the same way (gh run list -b <base> -R ' +
    repo +
    ' -L 5, and its failing logs), find the change that broke it, and fix it yourself in this run: ' +
    'on the open PR of mine that brought it in (its branch, marked as above, so its Publish lands it), else on this PR as the smallest change that makes it pass. ' +
    "Never hand a failure to another PR's agent or leave it for later: fix it here, or say exactly what needs me. " +
    'A flaky failure (unrelated to the change, passes on a re-run): re-run only the failed jobs (gh run rerun <run id> --failed -R ' +
    repo +
    ') and change no code. ' +
    'A runner problem (cancelled, shutdown signal, out of memory) is flaky once; the same one again is a cause to find (a job that outgrew its memory, a step that hangs), not another re-run. ' +
    "A run still in progress: don't wait and don't re-run over it, leave a watch for it (deck-watch) and say so. " +
    "Don't push and don't post. " +
    (stacked
      ? 'End with one line per PR: `PR #N: marked` (a fix waits for Publish), `PR #N: nothing to change: flaky, re-ran`, or `PR #N: needs you: <why>`.'
      : 'End with what failed, why, and what you marked or re-ran.')
  )
}
