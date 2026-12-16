// Everyday tools around a PR, grouped by what they act on, each runnable on one PR, its whole stack,
// or every PR it fits at once. Every one reports into the PR's activity feed, step by step.
import { ciAsk } from './ci.ts'
import { reach } from './launch.ts'
import { checkedOut, missingError, missingFor, reviewIn } from './setup.ts'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { promisify } from 'node:util'
import { critOfPr, refreshCrit } from './crit.ts'
import { fill, WT_DIR } from './config.ts'
import { applyFixes, pendingFor } from './fixes.ts'
import { Classed, classify, retryOrStop, type Kind, type Remedy } from './errors.ts'
import { onceIn } from './effects.ts'
import { BOOT, HOOKS_DIR } from './gate.ts'
import { canReplay, landInMemory, type Outcome } from './land.ts'
import { bus, cancel, children, enqueue, enqueueExplain, note, parseLine, type Activity } from './runner.ts'
import { config, save, state, STATE_DIR, type Pr, type StackRef, addSpend, heldRebase } from './store.ts'
import { providerFor, spawnAgent, tokensOf } from './providers.ts'
import { predictConflict } from './conflicts.ts'
import { authFailed, checkClaudeAuth } from './claudeLogin.ts'
import { transition } from './lifecycle.ts'
import { dropStaleNext, restack } from './github.ts'
import { shq } from './shell.ts'
import { assertCommand, mayAuto } from './publish.ts'

const run = promisify(execFile)
// every command these tools run: one that would leave the machine asks the switch first (publish.ts), so an automatic one
// is held while publishing is off and one you clicked goes, under your click's grant
const sh = async (cmd: string, args: string[], cwd?: string) => {
  assertCommand(cmd, args)
  return (await run(cmd, args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim()
}

/** Where a tool's steps go: the PR's feed, plus any mirrored ones (the Exec ticket it was run from). */
export type Log = (a: Omit<Activity, 'at'>) => void
const feedLog =
  (ids: string[]): Log =>
  (a) => {
    const at = new Date().toISOString()
    for (const id of ids) note(id, { at, ...a })
  }
/** A command run as a step: shown in the feed like the agent's own Bash calls, then run. */
const step = (log: Log, cmd: string, args: string[], cwd?: string) => {
  log({ kind: 'tool', tool: 'Bash', text: [cmd, ...args].join(' ').slice(0, 300) })
  return sh(cmd, args, cwd)
}
/**
 * Our own worktree for a rebase or an alignment, made fresh. One stopped halfway (a restart, a crash) leaves git's lock
 * and its unfinished merge or rebase in it: cleared first, so the next run doesn't fail on "remove the file manually".
 */
async function abortStopped(git: (args: string[], cwd?: string) => Promise<string>, dir: string) {
  const gitdir = await git(['rev-parse', '--absolute-git-dir'], dir).then(
    (t) => t.trim(),
    () => '',
  )
  if (gitdir)
    await Promise.all(['index.lock', 'HEAD.lock', 'AUTO_MERGE.lock'].map((f) => rm(join(gitdir, f), { force: true })))
  for (const op of ['merge', 'rebase', 'am']) await git([op, '--abort'], dir).catch(() => {})
}
async function clearWorktree(git: (args: string[], cwd?: string) => Promise<string>, dir: string) {
  // a main checkout (its .git a folder, not a worktree's file) is never ours to clear
  if (existsSync(join(dir, '.git')) && statSync(join(dir, '.git')).isDirectory())
    throw new Error(`${dir} is a checkout, not a worktree of ours`)
  if (existsSync(dir)) await abortStopped(git, dir)
  await git(['worktree', 'remove', '--force', '--force', dir]).catch(() => {})
  await rm(dir, { recursive: true, force: true })
  await git(['worktree', 'prune']).catch(() => {})
}

export type Scope = 'this' | 'stack' | 'all'
// last: its latest step while it runs ("#5848 rebased onto #5847"), so a long one never looks stuck
export type Op = {
  action: string
  label: string
  state: 'running' | 'done' | 'failed'
  at: string
  endedAt?: string
  result?: string
  error?: string
  scope?: Scope
  last?: string
  steps?: Step[]
  interrupted?: boolean
  phase?: string
  kind?: Kind
  remedy?: Remedy
} // a failure's kind and the way past it, when its words were recognised (errors.ts): the caller offers that, not a blind retry
// a running op's latest steps, newest last: a command it ran (shown as code) or a line it said
export type Step = { text: string; cmd?: boolean; at: string }
/** The latest tool run per PR, kept in state so it survives a restart. One still running when the server stopped did
 * not finish: it comes back as interrupted, so the page never claims it is running or forgets it failed. */
class Ops extends Map<string, Op> {
  set(id: string, op: Op) {
    super.set(id, op)
    state.ops = { ...state.ops, [id]: op }
    return this
  }
  delete(id: string) {
    const had = super.delete(id)
    if (state.ops) delete state.ops[id]
    return had
  }
}
const cut: string[] = [] // the PRs whose op this start cut (not the ones an earlier start did)
export const ops = new Ops(
  Object.entries(state.ops ?? {}).map(([id, op]) => [
    id,
    op.state === 'running'
      ? // interrupted: a restart cut it, nothing of it went out (a land pushes once, at its end), so it isn't a failure to hold for you
        ((op.result = 'interrupted when Concierge restarted; nothing more was done'),
        (op.interrupted = true),
        cut.push(id),
        transition(
          'op',
          id,
          op.at,
          op,
          'failed',
          'restart',
          { endedAt: new Date().toISOString() },
          { kind: op.action },
        ))
      : op,
  ]),
)

/** What a restart may run again by itself, and what its PRs are told. A rebase and an align push once, at their end, so
 *  one cut mid-way pushed nothing; a Publish may have landed its fast part already, and running it again lands only the rest. */
export const RESUMABLE: Record<string, string> = {
  'smart-rebase': 'Concierge restarted while it was rebasing: nothing was pushed. It runs again now.',
  'align-stack': 'Concierge restarted while it was aligning the stack: nothing was pushed. It runs again now.',
  publish: 'Concierge restarted while it was publishing. It runs again now, and lands only what is still left.',
}
/**
 * The ops this start cut, as what to run again: one per run that was going (a stack's rebase or land is one run shown
 * on each of its PRs: it is run again once, from the PR that carries its scope, else its topmost), each with the note
 * for its PRs. `took(key)`: true the first time (the effects ledger), so it happens once per interruption.
 * ponytail: once per PR and action in ten minutes, so a server that keeps dying mid-rebase doesn't rebase on every
 * start; past that the op stays interrupted, with its retry. Two stacks of the same size in one repository cut by the
 * same restart share a label and count as one run: the second keeps its retry button.
 */
export function interruptedRuns(
  cutOps: [string, Pick<Op, 'action' | 'label' | 'scope' | 'interrupted' | 'state'>][],
  took: (key: string) => boolean,
): { id: string; action: string; scope: Scope; notes: string[]; text: string }[] {
  const out: { id: string; action: string; scope: Scope; notes: string[]; text: string }[] = []
  const groups = new Map<string, [string, Pick<Op, 'action' | 'label' | 'scope'>][]>()
  for (const [id, op] of cutOps) {
    if (!op.interrupted || op.state !== 'failed' || !RESUMABLE[op.action]) continue
    // one run shows on every PR it holds under one label: a lone PR's is its own group
    const repo = id.split('#')[0],
      k = /stack of \d+/.test(op.label) ? `${repo}|${op.action}|${op.label}` : id
    groups.set(k, [...(groups.get(k) ?? []), [id, op]])
  }
  for (const g of groups.values()) {
    const num = (id: string) => Number(id.split('#')[1]) || 0
    const [id, op] = g.find(([, o]) => o.scope) ?? [...g].sort((a, b) => num(b[0]) - num(a[0]))[0]
    if (!took(`resume:${op.action}:${id}`)) continue
    out.push({
      id,
      action: op.action,
      scope: op.scope ?? (g.length > 1 ? 'stack' : 'this'),
      notes: g.map(([x]) => x),
      text: RESUMABLE[op.action],
    })
  }
  return out
}
/**
 * After a start: an op a restart cut is never left silent. Its PRs' feeds say what happened, and the same action runs
 * again with the same scope, once. A restart killed a Smart rebase at "(2 of 5)" and nothing resumed it or said so.
 * `run`: how to run it again (index.ts: runAction, and Publish through its own plan). Returns how many it started.
 */
// the actions that leave the machine (a push, a write to GitHub)
const SENDS = new Set(['publish', 'smart-rebase', 'straighten-stack', 'link-stack', 'rerun-ci', 'ready', 'align-stack'])
export function resumeInterrupted(
  run: (prId: string, action: string, scope: Scope) => void,
  say: (prId: string, text: string) => void,
): number {
  const list = interruptedRuns(
    cut.splice(0).flatMap((id): [string, Op][] => {
      const o = ops.get(id)
      return o ? [[id, o]] : []
    }),
    (key) => onceIn((state.effects ??= {}), key, 600_000),
  )
  for (const r of list) {
    // one that pushes or writes to GitHub was your click, and that click's grant ended with the restart: while publishing
    // is off it isn't run again by itself, it is said instead (press it again: your click is the approval)
    if (SENDS.has(r.action) && !mayAuto(`resume:${r.id}:${r.action}`, `${r.action} on ${r.id}, cut by a restart`)) {
      say(
        r.id,
        `${r.text.split('.')[0]}. Publishing is off, so it wasn't run again by itself: run it again (your click publishes it).`,
      )
      continue
    }
    for (const id of r.notes) say(id, r.text)
    try {
      run(r.id, r.action, r.scope)
    } catch (e) {
      say(r.id, `It couldn't run again by itself: ${(e as Error).message}`)
    }
  }
  if (list.length) save()
  return list.length
}

export const busy = (p: Pr) =>
  p.job?.state === 'queued' || p.job?.state === 'running' || ops.get(p.id)?.state === 'running'
const critDown = (p: Pr) => {
  const c = critOfPr(p)
  return !!p.job?.reviewDone && !busy(p) && !!c?.port && !!c.sessionKey && !c.live
}
const tracked = (s: StackRef) => state.prs[`${s.repo}#${s.number}`]
/** Your whole stack, bottom to top, when every PR in it is yours (the only ones a rebase may force-push). */
const myStack = (p: Pr) => (p.mine && p.stack?.every((s) => s.author === p.author.login) ? p.stack : undefined)

type Def = {
  id: string
  group: 'Pull request' | 'Stack' | 'crit' | 'Agent'
  label: string
  hint: string
  confirm?: string // asked before running ({n} is how many PRs)
  applies: (p: Pr) => boolean
  scopes: Scope[]
  // one call per target; a stack-wide action gets the whole chain at once. `mirror`: extra feeds to report into
  go: (targets: Pr[], scope: Scope, mirror: string[], hold?: boolean) => Promise<unknown> | unknown
}

const DEFS: Def[] = [
  {
    id: 'link-stack',
    group: 'Stack',
    label: 'Link into stack',
    scopes: ['this'],
    hint: 'It is built on another PR, but GitHub does not list it in that stack, so reviewers see it on its own. Links the whole chain into one stack (gh stack link).',
    confirm: 'Link this chain of PRs into one stack on GitHub? Nothing in the code changes.',
    applies: (p) => !!p.unlinked && !!p.stack && checkedOut(p.repo) && !busy(p),
    go: (targets) =>
      Promise.all(
        targets.map((p) =>
          linkChain(
            p,
            p.stack!.map(tracked).filter((x): x is Pr => !!x && !x.closed),
            'Link into stack',
          ),
        ),
      ),
  },
  {
    id: 'straighten-stack',
    group: 'Stack',
    label: 'Restack into one line',
    scopes: ['this', 'stack'],
    hint: 'Two of your PRs sit on the same base: each goes on top of the one before it (by number), pushed with lease, its base set on GitHub, and the line linked as one stack.',
    confirm: 'Restack {n} into one line: rebase, force-push with lease and change their bases on GitHub. Continue?',
    applies: (p) => !!p.mine && checkedOut(p.repo) && !busy(p) && isTree(treeOf(p)),
    go: (targets, _, mirror) => {
      const line = treeOf(targets[0])
      const working = line.filter((x) => x.job?.state === 'running' || x.job?.state === 'queued')
      if (working.length)
        throw new Error(`${working.map((x) => `#${x.number}`).join(', ')} still working: restack once done`)
      return straighten(line, mirror)
    },
  },
  {
    id: 'smart-rebase',
    group: 'Pull request',
    label: 'Smart rebase',
    scopes: ['this', 'stack', 'all'],
    hint: 'Rebase onto the latest base, cascading up the stack. Conflicts go to the agent to resolve. Force-pushes with lease; your local checkouts are left alone.',
    confirm: 'Smart rebase {n}: rebase onto the latest base and force-push (with lease). Continue?',
    applies: (p) => !!p.mine && checkedOut(p.repo) && !busy(p),
    go: (targets, scope, mirror, hold) => {
      // a stack rebases as one cascade; "all" makes one cascade per stack you own plus each lone PR
      const chains = new Map<string, Pr[]>()
      for (const p of targets) {
        const chain = scope !== 'this' && myStack(p)
        const key = chain ? `${p.repo}:${chain[0].number}` : p.id
        // a merged PR has left the stack: its branch is often deleted, and what sat on it now sits on its base
        if (!chains.has(key)) chains.set(key, chain ? chain.map(tracked).filter((x): x is Pr => !!x && !x.closed) : [p])
      }
      // a stack moves only when none of its agents is working: one mid-run would build on a branch that just moved
      const working = [...chains.values()]
        .filter((c) => c.length > 1)
        .flatMap((c) => c.filter((x) => x.job?.state === 'running' || x.job?.state === 'queued'))
      if (working.length)
        throw new Error(
          `${working.map((x) => `#${x.number}`).join(', ')} ${working.length === 1 ? 'is' : 'are'} still working: land once ${working.length === 1 ? 'it finishes' : 'they finish'}`,
        )
      for (const chain of chains.values()) void smartRebase(chain, mirror, !hold)
    },
  },
  {
    id: 'finalize',
    group: 'Pull request',
    label: 'Finish the last comments',
    scopes: ['this', 'stack', 'all'],
    hint: 'Approved, but reviewers still asked for things: a revise brings those threads into crit to fix or answer, then Push & reply.',
    applies: (p) =>
      !!p.mine &&
      p.reviewDecision === 'APPROVED' &&
      (p.awaiting ?? p.unresolved ?? 0) > 0 &&
      !!config.repos[p.repo] &&
      !busy(p),
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'finalize',
            'Finish the last comments',
            async () => {
              enqueue(p, 'revise')
              return `revise queued for ${p.awaiting ?? p.unresolved} thread${(p.awaiting ?? p.unresolved) === 1 ? '' : 's'}`
            },
            mirror,
            false,
          ),
        ),
      ),
  },
  {
    id: 'rerun-ci',
    group: 'Pull request',
    label: 'Re-run failed checks',
    scopes: ['this', 'stack', 'all'],
    hint: 'Re-run the failed jobs of every failed workflow on the head commit.',
    applies: (p) => !!p.mine,
    go: (targets, _, mirror) =>
      targets.map((p) =>
        track(
          p,
          'rerun-ci',
          'Re-run failed checks',
          async (log) => {
            const runs = JSON.parse(
              await step(log, 'gh', [
                'run',
                'list',
                '-R',
                p.repo,
                '--commit',
                p.headSha,
                '--json',
                'databaseId,conclusion',
                '--limit',
                '50',
              ]),
            ) as { databaseId: number; conclusion: string }[]
            const failed = runs.filter((r) => ['failure', 'cancelled', 'timed_out'].includes(r.conclusion))
            for (const r of failed)
              await step(log, 'gh', ['run', 'rerun', String(r.databaseId), '--failed', '-R', p.repo])
            return failed.length
              ? `re-running ${failed.length} workflow${failed.length === 1 ? '' : 's'}`
              : 'nothing failed'
          },
          mirror,
        ),
      ),
  },
  {
    id: 'fix-ci',
    group: 'Pull request',
    label: 'Fix CI',
    scopes: ['this', 'stack', 'all'],
    hint: 'An agent reads the failing checks on the head commit and fixes the cause as a fix for Publish (a flaky one it re-runs). Nothing is pushed until you publish.',
    applies: (p) => !!p.mine && !!config.repos[p.repo] && !busy(p) && !(p.stack && p.stack.length > 1), // a stack's reds go to its one pass (index.ts fixCi)
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'fix-ci',
            'Fix CI',
            async () => {
              const again = !!p.ci?.sig && p.ciFixedFor === p.ci.sig
              if (p.ci?.sig) {
                p.ciFixedFor = p.ci.sig
                p.ciFixAt = new Date().toISOString()
              } // this red is taken: the next sync's same red doesn't offer it again (flow.ts ciRed)
              enqueue(
                p,
                'reply',
                ciAsk(p.repo, [{ number: p.number, head: p.head, failing: p.ci?.failing, again }], false),
                'Fix CI',
              )
              return 'an agent is on it'
            },
            mirror,
            false,
          ),
        ),
      ),
  },
  {
    id: 'ready',
    group: 'Pull request',
    label: 'Mark ready for review',
    scopes: ['this', 'stack', 'all'],
    hint: 'Take the draft flag off, so reviewers get notified.',
    confirm: 'Mark {n} ready for review? Reviewers get notified.',
    applies: (p) => !!p.mine && p.draft,
    go: (targets, _, mirror) =>
      targets.map((p) =>
        track(
          p,
          'ready',
          'Mark ready',
          (log) => step(log, 'gh', ['pr', 'ready', String(p.number), '-R', p.repo]).then(() => 'ready for review'),
          mirror,
        ),
      ),
  },
  {
    id: 'review-stack',
    group: 'Stack',
    label: 'Review the stack',
    scopes: ['stack'],
    hint: 'Open your stack command in the terminal: it works each PR bottom to top, reviewing others’ and revising yours.',
    applies: (p) => !!config.agent.stack && !!p.stack && checkedOut(p.repo),
    go: ([p], _, mirror) =>
      track(
        p,
        'review-stack',
        'Review the stack',
        async (log) => {
          const n = await step(log, 'gh', [
            'api',
            `repos/${p.repo}/pulls/${p.number}`,
            '--jq',
            '.stack.number // empty',
          ])
          if (!/^\d+$/.test(n)) throw new Error('GitHub has no stack for this PR')
          // repoPath is from config.json and n is digits only: nothing user-typed reaches the shell
          const command = fill(config.agent.stack!, { stack: n, number: p.number, repo: p.repo })
          openTerminal(`cd ${shq(config.repos[p.repo])} && claude ${shq(command)}`)
          return `opened ${command} in your terminal`
        },
        mirror,
      ),
  },
  {
    id: 'crit-restart',
    group: 'crit',
    label: 'Restart crit',
    scopes: ['this', 'stack', 'all'],
    hint: 'Bring a stopped crit back on the same port with the same session. Comments are kept.',
    applies: (p) => reviewIn() !== 'concierge' && critDown(p) && checkedOut(p.repo),
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'crit-restart',
            'Restart crit',
            (log) => restartCrit(p, log).then((port) => `back on :${port}`),
            mirror,
          ),
        ),
      ),
  },
  {
    id: 'crit-stop',
    group: 'crit',
    label: 'Stop crit',
    scopes: ['this', 'stack', 'all'],
    hint: 'Stop the crit daemon to free its port and memory. Restart brings it back with your comments.',
    applies: (p) => !!critOfPr(p)?.live,
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'crit-stop',
            'Stop crit',
            async (log) => {
              const c = critOfPr(p)
              if (!c?.pid) return 'not running'
              log({ kind: 'tool', tool: 'Bash', text: `kill ${c.pid} (crit :${c.port})` })
              process.kill(c.pid, 'SIGTERM')
              return `stopped :${c.port}; Restart crit brings it back with your comments`
            },
            mirror,
          ),
        ),
      ),
  },
  {
    id: 'rerun',
    group: 'Agent',
    label: 'Re-run from scratch',
    scopes: ['this', 'stack', 'all'],
    hint: 'Start the review (or revise, on your PRs) over. The current crit session is replaced.',
    confirm: 'Re-run {n} from scratch? Their crit sessions are replaced.',
    applies: (p) => !!config.repos[p.repo] && !busy(p),
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'rerun',
            'Re-run from scratch',
            async () => {
              enqueue(p, p.mine ? 'revise' : 'review')
              return `${p.mine ? 'revise' : 'review'} queued`
            },
            mirror,
            false,
          ),
        ),
      ),
  },
  {
    id: 'explain',
    group: 'Agent',
    label: 'Re-explain',
    scopes: ['this', 'stack', 'all'],
    hint: 'Rebuild the Explain maps against the current head.',
    applies: (p) => !!config.repos[p.repo] && p.explain?.state !== 'running' && p.explain?.state !== 'queued',
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'explain',
            'Re-explain',
            async () => {
              enqueueExplain(p, true)
              return 'queued; the Explain tab updates when it is done'
            },
            mirror,
            false,
          ),
        ),
      ),
  },
  {
    id: 'cancel',
    group: 'Agent',
    label: 'Cancel run',
    scopes: ['this', 'stack', 'all'],
    hint: 'Stop the agent run that is going or queued.',
    applies: (p) => p.job?.state === 'queued' || p.job?.state === 'running',
    go: (targets, _, mirror) =>
      Promise.all(
        targets.map((p) =>
          track(
            p,
            'cancel',
            'Cancel run',
            async () => {
              cancel(p)
              return 'cancelled'
            },
            mirror,
            false,
          ),
        ),
      ),
  },
]

/** Who `scope` reaches from `p`: itself, its stack (tracked PRs only), or every open PR on the same side (yours / to review). */
function targets(d: Def, p: Pr, scope: Scope): Pr[] {
  const pool =
    scope === 'this'
      ? [p]
      : scope === 'stack'
        ? ((p.stack?.map(tracked).filter(Boolean) as Pr[]) ?? [])
        : Object.values(state.prs).filter((x) => !x.closed && !x.dismissed && !!x.mine === !!p.mine)
  if (d.id === 'review-stack') return p.stack && d.applies(p) ? [p] : []
  if (d.id === 'smart-rebase' && scope === 'stack' && !myStack(p)) return []
  return pool.filter(d.applies)
}

/** The menu for one PR: every action with how many PRs each scope would touch. */
/** The command an action runs, for the skills it needs: a review or revise run, or the stack command. */
const commandOf = (id: string, p: Pr) =>
  id === 'rerun'
    ? config.agent[p.mine ? 'revise' : 'review'].command
    : id === 'finalize'
      ? config.agent.revise.command
      : id === 'review-stack'
        ? config.agent.stack
        : undefined
export const actionsFor = (p: Pr) =>
  DEFS.map(({ id, group, label, hint, confirm, scopes }) => {
    const d = DEFS.find((x) => x.id === id)!
    return {
      id,
      group,
      label,
      hint,
      confirm,
      missing: missingFor(commandOf(id, p)),
      counts: Object.fromEntries(scopes.map((s) => [s, targets(d, p, s).length])) as Partial<Record<Scope, number>>,
    }
  })

/** Run an action. `mirror`: feeds that also get its steps (an Exec ticket's run, when started from the ticket). */
// hold: a rebase that a Publish follows in the same plan stays here, unpushed (the push would move the PRs under the plan's other steps)
export async function runAction(p: Pr, id: string, scope: Scope, mirror: string[] = [], hold = false) {
  // the automatic alignment after a push (alignStacks) isn't a listed action: trying it again runs it now, same heads or not
  if (id === 'align-stack') {
    const stack = myStack(p)
    if (!stack || !checkedOut(p.repo))
      throw new Error(`Not a stack of yours with ${p.repo} checked out on this machine: nothing to align here`)
    alignTried.delete(`${p.repo}:${stack[0].number}`)
    const chain = stack.map(tracked).filter((x): x is Pr => !!x && !x.closed)
    if (!chain.some((x) => x.behindBase)) {
      ops.delete(p.id)
      save()
      bus.emit('change')
      return { label: 'Align the stack', count: 0 }
    } // already aligned
    alignStacks(chain)
    bus.emit('change')
    return { label: 'Align the stack', count: chain.length }
  }
  const d = DEFS.find((x) => x.id === id)
  if (!d) throw new Error(`Unknown action "${id}": one of ${DEFS.map((x) => x.id).join(', ')}`)
  // a scope it doesn't take: the nearest it does (link-stack is for the stack, run from its top PR), never a refusal
  if (!d.scopes.includes(scope)) {
    const top = scope !== 'this' && p.stack?.length ? tracked(p.stack.at(-1)!) : undefined
    return runAction(top && !top.closed ? top : p, id, d.scopes.includes('stack') ? 'stack' : 'this', mirror, hold)
  }
  const missing = missingFor(commandOf(id, p))
  if (missing.length) throw new Error(missingError(missing))
  const list = targets(d, p, scope)
  if (!list.length) {
    // trying a failed one again, and there's nothing left to do (another run did it, or GitHub caught up): what it failed
    // at is no longer so, so the failure goes instead of staying on the PR with a button that can only refuse
    const o = ops.get(p.id)
    if (o?.action === id && o.state === 'failed') {
      ops.delete(p.id)
      save()
      bus.emit('change')
      return { label: d.label, count: 0, done: `${d.label}: already done, so the old failure is cleared` }
    }
    // say why, so an agent offering it again knows what to change (a step refused with no reason gets dropped, or retried blind)
    const why = !p.mine
      ? 'not your PR'
      : !checkedOut(p.repo)
        ? `no checkout of ${p.repo} on this machine`
        : busy(p)
          ? `#${p.number} is busy (${ops.get(p.id)?.state === 'running' ? ops.get(p.id)!.label : 'its agent is working'})`
          : 'nothing to do here'
    throw new Error(`${d.label}: ${why}`)
  }
  await d.go(list, scope, mirror, hold)
  // remember how it was run, so a failure can offer the same run again
  for (const t of list) {
    const o = ops.get(t.id)
    if (o?.action === id) o.scope = scope
  }
  bus.emit('change')
  return { label: d.label, count: list.length }
}

// --- the runnable pieces --------------------------------------------------------------------

let openTerminal: (cmd: string) => void = () => {}
export const setTerminal = (f: (cmd: string) => void) => {
  openTerminal = f
}

/**
 * Run `work` as `p`'s tool op: a section in the feed (and any mirrored feeds), each step `work` logs, then the outcome.
 * `chip`: show it as the PR's current op (off for actions that hand over to a run with its own status).
 */
/** Ask the container's root side (the entrypoint's loop) to give the clones' files back to Concierge: true once it did. */
async function healed() {
  if (!process.env.DECK_CLONES && !process.env.CLAUDE_CONFIG_DIR) return false // not in the container: nobody to ask
  const ask = join(STATE_DIR, 'heal-permissions')
  try {
    writeFileSync(ask, '')
  } catch {
    return false
  }
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    if (!existsSync(ask)) return true
  }
  await rm(ask, { force: true }).catch(() => {})
  return false
}

async function track(
  p: Pr,
  action: string,
  label: string,
  work: (log: Log) => Promise<string>,
  mirror: string[] = [],
  chip = true,
) {
  const feed = feedLog([p.id, ...mirror])
  // every step also becomes the op's latest line, on it and on the PRs it holds (a land's), shown at most every 2s
  let shown = 0
  const log: Log = (e) => {
    feed(e)
    if (e.kind === 'result' || e.kind === 'you' || !('text' in e) || !e.text) return
    // a git command reads as one: its -c settings dropped, its shas cut to 9
    const last = String(e.text)
      .split('\n')[0]
      .replace(/ -c \S+/g, '')
      .replace(/\b([0-9a-f]{9})[0-9a-f]{31}\b/g, '$1')
      .slice(0, 160)
    const st: Step = { text: last, ...(e.kind === 'tool' && { cmd: true }), at: new Date().toISOString() }
    for (const id of [p.id, ...mirror]) {
      const o = ops.get(id)
      if (o?.state === 'running') {
        o.last = last
        o.steps = [...(o.steps ?? []), st].slice(-3)
      }
    }
    if (Date.now() - shown > 2000) {
      shown = Date.now()
      bus.emit('change')
    }
  }
  const at = new Date().toISOString()
  const op = transition(
    'op',
    p.id,
    at,
    { action, label, state: 'queued', at } as unknown as Op,
    'running',
    'you asked',
    {},
    { kind: action },
  )
  if (chip) ops.set(p.id, op)
  log({ kind: 'you', text: mirror.length ? `${label} · ${p.repo.split('/')[1]}#${p.number}` : label })
  bus.emit('change')
  try {
    // files that aren't Concierge's to replace (left by a command run as root): the container's entrypoint gives them
    // back when asked, and the work runs again once, instead of failing on something it can put right itself
    op.result = await work(log).catch(async (e: Error & { stderr?: string }) => {
      if (classify(String(e.stderr || e.message)).kind !== 'permission' || !(await healed())) throw e
      log({
        kind: 'text',
        text: "Some files there weren't Concierge's to replace: ownership repaired, running it again",
      })
      return work(log)
    })
    transition('op', p.id, op.at, op, 'done', 'done', {}, { kind: action })
    log({ kind: 'result', text: `${label}: ${op.result}` })
  } catch (e) {
    op.result = String((e as Error).message)
      .split('\n')
      .slice(-3)
      .join(' ')
      .slice(0, 400)
    op.error = op.result
    // what kind of failure, when its words say (errors.ts): the caller offers its remedy instead of the same run again
    const c =
      e instanceof Classed ? e : classify(String((e as Error & { stderr?: string }).stderr || (e as Error).message))
    if (c.kind !== 'unknown') Object.assign(op, { kind: c.kind, ...(c.remedy && { remedy: c.remedy }) })
    transition('op', p.id, op.at, op, 'failed', 'error', {}, { kind: action })
    log({ kind: 'error', text: `${label} failed: ${op.result}` })
  }
  op.endedAt = new Date().toISOString()
  save() // the outcome survives a restart
  bus.emit('change')
  bus.emit('poll') // the new heads, CI and drafts show without waiting for the next poll
  return op
}

export async function restartCrit(p: Pr, log: Log = () => {}) {
  if (reviewIn() === 'concierge')
    throw new Error('crit is turned off: reviews are read in Concierge (Settings, Reviews)')
  const crit = critOfPr(p)
  if (!p.job || !crit?.sessionKey || !crit.port) throw new Error('No crit session to restart')
  if (crit.live) return crit.port
  const cwd = p.job.critCwd
  if (!cwd || !existsSync(cwd))
    throw new Error('crit’s folder is gone (worktree removed). Re-run to start a new session.')
  // sessionKey and port come from crit's own files; cwd from its live session: nothing typed by a user reaches the command
  log({
    kind: 'tool',
    tool: 'Bash',
    text: `CRIT_PORT=${crit.port} crit --session ${crit.sessionKey} --no-open  (in ${cwd})`,
  })
  spawn('crit', ['--session', crit.sessionKey, '--no-open'], {
    cwd,
    env: { ...process.env, CRIT_PORT: String(crit.port) },
    detached: true,
    stdio: 'ignore',
  }).unref()
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 500))
    await refreshCrit()
    if (critOfPr(p)?.live) {
      bus.emit('change')
      return crit.port
    }
  }
  throw new Error('crit did not come back; try Resume to restart it from the session')
}

const RESOLVE =
  'A git rebase in this directory stopped on conflicts. Resolve them: keep the intent of both sides (the base moved; ' +
  "this branch's change must still do what it did), `git add` the files, and `git rebase --continue` (with GIT_EDITOR=true). " +
  'Repeat until the rebase finishes. Do not push, do not run `git rebase --abort`, and do not change anything beyond the conflicts. ' +
  'When the base rewrote the code a commit changed (renamed helpers, moved files, a new design for the same thing), resolving it means ' +
  "porting that commit's change onto the base's new code: do what the commit did, the way the new code does things, and no more than it " +
  'did. That is resolving, not new work, so do it; a large conflict is not a reason to stop. Stop (leave the rebase where it is) only when ' +
  'the base deliberately removed what the commit builds on, so there is nothing to port it onto; then say exactly why. ' +
  'If git stops on a commit whose change is already in the history (an empty pick, or "nothing to commit"), run `git rebase --skip`; ' +
  'never edit the rebase todo file. To keep one side of a file, edit the file and remove the conflict markers: `git checkout --ours/--theirs` ' +
  'is refused here. End with one line per conflict you resolved, and one line starting PORTED <short sha>: per commit you had to port ' +
  'onto rewritten code, saying what it does now and what you could not check (tests you could not run).'

// Docker's file sharing on a Mac reports inode and ctime inconsistently, so git takes a clean file for a changed one
// ("Your local changes would be overwritten"). In rebase worktrees, compare only mtime and size, which it reports reliably.
// No hooks either: the repo's commit hooks (husky) guard commits someone writes, and need an install a throwaway
// worktree never has; a rebase or a merge here only moves commits that were already made, so it runs without them.
const STAT_SAFE = ['-c', 'core.checkStat=minimal', '-c', 'core.trustctime=false', '-c', 'core.hooksPath=/dev/null']
const STAT_SAFE_ENV = {
  GIT_CONFIG_COUNT: '3',
  GIT_CONFIG_KEY_0: 'core.checkStat',
  GIT_CONFIG_VALUE_0: 'minimal',
  GIT_CONFIG_KEY_1: 'core.trustctime',
  GIT_CONFIG_VALUE_1: 'false',
  GIT_CONFIG_KEY_2: 'core.hooksPath',
  GIT_CONFIG_VALUE_2: '/dev/null',
}

/**
 * Rebase `chain` (bottom to top, one PR or a whole stack) onto the latest base: the bottom onto origin/<its base>,
 * each next one onto the new tip below it. Works in a detached throwaway worktree, so branches checked out
 * elsewhere (crit, revise) are untouched, then force-pushes every moved branch in one atomic push with lease.
 */
// many phases change at once (a one-pass land: all at the end): one change to the page per half second, not one each
let pending: NodeJS.Timeout | undefined
const soon = () => {
  pending ??= setTimeout(() => {
    pending = undefined
    bus.emit('change')
  }, 500)
}

// a tool run's worktree (a Publish, an align, a smart rebase) comes from the agents' pool too (gate.ts concierge-wt), taken
// for every branch of the chain, so the Circuit shows it on each PR it holds; given back when the run ends
const inPool = (dir: string) => dir.startsWith(join(WT_DIR, 'pool') + '/')
async function pooled<T>(repo: string, chain: { head: string }[], fn: (dir: string) => Promise<T>): Promise<T> {
  const tool = join(HOOKS_DIR, 'bin', 'concierge-wt')
  // its lease is this server's life (srv-<boot>): it holds until given back, or until the server restarts
  const env = {
    ...process.env,
    CONCIERGE_RUN: `srv-${BOOT}`,
    CONCIERGE_WT_FOR: chain.map((p) => p.head).join(','),
    CONCIERGE_WT_NOINSTALL: '1',
  }
  const dir = (
    await promisify(execFile)(tool, [`origin/${chain[0].head}`], {
      cwd: repo,
      env,
      timeout: 1_800_000,
      maxBuffer: 1 << 24,
    })
  ).stdout
    .trim()
    .split('\n')
    .pop()!
  try {
    return await fn(dir)
  } finally {
    await promisify(execFile)(tool, ['done', dir], { cwd: repo }).catch(() => {})
  }
}

/** Rebase (and, in a stack, land) a chain: the op it ended with, once every branch moved or nothing did. */
export function smartRebase(chain: Pr[], mirror: string[] = [], push = true) {
  const top = chain.at(-1)!
  const label = chain.length > 1 ? `Smart rebase (stack of ${chain.length})` : 'Smart rebase'
  const repo = config.repos[top.repo]
  // the work runs once; every PR in the stack gets its steps, so each one's feed tells the whole story
  const others = chain.slice(0, -1)
  for (const p of others)
    ops.set(p.id, { action: 'smart-rebase', label, state: 'running', at: new Date().toISOString() })
  let dir = ''
  return track(
    top,
    'smart-rebase',
    label,
    (log) =>
      pooled(repo, chain, (d) =>
        rebaseChain(
          repo,
          (dir = d),
          chain,
          (n) => {
            log({ kind: 'text', text: `#${n} has conflicts: the agent is resolving them` })
            return resolveConflicts(dir, top.id, log)
          },
          log,
          (i, s) => {
            const o = ops.get(chain[i].id)
            if (o?.state === 'running' && o.phase !== s) {
              o.phase = s
              soon()
            }
          },
          false,
          push,
        ),
      ),
    [...others.map((p) => p.id), ...mirror],
  ).then((op) => {
    // in a stack, even one PR lands its side branch
    for (const p of others) ops.set(p.id, { ...op })
    save()
    bus.emit('change')
    return op
  })
}

/** Publish: the ledger's pending fixes of these PRs (bottom..tip) go on, each on its PR as GitHub has it; every PR above
 *  one that changed is restacked onto it; one atomic push. Nothing else moves: no base update, no other PR rewritten.
 *  The fixes it took are landed or spent, by content (fixes.ts). */
/** After a push of ours: each moved PR's head is the pushed commit at once, not at the next sync. The old head's red checks
 *  are no longer this PR's verdict (it showed red again between Publish and the sync, its fixes landed, nothing purple left);
 *  the next sync reads the new head's checks. */
export function movedTo(
  repo: string /* the clone's path, or owner/name */,
  moved: { p: { number: number }; to: string }[],
  prs: Record<string, Pick<Pr, 'repo' | 'number' | 'headSha' | 'job'>> = state.prs,
) {
  for (const m of moved)
    for (const x of Object.values(prs))
      if ((x.repo === repo || config.repos[x.repo] === repo) && x.number === m.p.number && x.headSha !== m.to) {
        dropStaleNext(x as Pr)
        x.headSha = m.to
      }
  if (moved.length && prs === state.prs) save()
}
export function landStack(chain: Pr[], mirror: string[] = []) {
  const top = chain.at(-1)!
  const label = `Smart publish (${chain.length === 1 ? `#${top.number}` : `stack of ${chain.length}`})`
  const repo = config.repos[top.repo]
  const others = chain.slice(0, -1)
  for (const p of others) ops.set(p.id, { action: 'publish', label, state: 'running', at: new Date().toISOString() })
  let dir = ''
  const fixes = chain.map((p) => pendingFor(state.fixes, p.id))
  const outcomes: Outcome[] = []
  const shape = chain.map((x) => ({ number: x.number, base: x.base, head: x.head, merge: false, at: heldRebase(x) }))
  return track(
    top,
    'publish',
    label,
    async (log) => {
      const say = (text: string) => log({ kind: 'text', text })
      // nothing to do: said at once, no fetch, no worktree
      if (!fixes.some((f) => f.length) && !chain.some((p) => p.behindBase || heldRebase(p)))
        return 'nothing to land: no fix waits and every PR sits on the one below'
      let r: string | undefined
      // in git's object store when this git can (seconds). A restack conflict stops the land at that PR: never an agent
      if (await canReplay()) {
        const got = await landInMemory(repo, shape, fixes, say)
        outcomes.push(...got.outcomes)
        movedTo(repo, got.moved)
        r = [
          got.moved.length ? `${got.moved.map((m) => `#${m.p.number}`).join(', ')} pushed` : 'nothing moved',
          got.stuck?.why,
        ]
          .filter(Boolean)
          .join('; ')
        // your local branches and gh stack's record follow after: the push is what you wait for
        const git = (args: string[], cwd = repo) => step(() => {}, 'git', args, cwd)
        void syncLocal(
          repo,
          chain.map((p, i) => ({ branch: p.head, from: got.old[i], to: got.fresh[i] })),
          git,
          () => {},
        ).catch(() => {})
        void syncGhStack(repo, shape, got.fresh, git, () => {}).catch(() => {})
        // Smart publish: a PR that conflicted is rebased from there up, the agent resolving the conflict, and pushed at the
        // end (its fixes and those above already landed, on the old copies). The fast land never waits; only this does
        const k = got.stuck ? chain.findIndex((p) => p.number === got.stuck!.number) : -1
        if (k > 0) {
          say(
            `#${chain[k].number} conflicts with #${chain[k - 1].number}: rebasing from there up, the agent resolving the conflict`,
          )
          const up = chain.slice(k - 1)
          const moved = await pooled(repo, up, async (d) => {
            dir = d
            return alignChain(
              repo,
              d,
              shape.slice(k - 1),
              (n, how) => {
                say(`#${n} has conflicts: the agent is resolving them`)
                return resolveConflicts(d, top.id, log, how)
              },
              log,
            )
          })
          r = [
            got.moved.length ? `${got.moved.map((m) => `#${m.p.number}`).join(', ')} pushed` : '',
            `rebased from #${chain[k].number} up: ${moved}`,
          ]
            .filter(Boolean)
            .join('; ')
        }
      }
      // a git without replay (before 2.44): through a worktree, a conflict there stops it, nothing pushed
      r ??= await pooled(repo, chain, async (d) => {
        dir = d
        const git = (args: string[], cwd = repo) => step(log, 'git', cwd === dir ? [...STAT_SAFE, ...args] : args, cwd)
        return alignChain(
          repo,
          dir,
          shape,
          (n) => {
            throw new Error(`#${n} conflicts with the PR below it as it is now; nothing was pushed`)
          },
          log,
          {
            has: (i) => fixes[i].length > 0,
            go: async (i) => {
              say(
                `#${chain[i].number}: applying ${fixes[i].length} fix${fixes[i].length === 1 ? '' : 'es'} from the ledger (${fixes[
                  i
                ]
                  .flatMap((f) => f.subjects)
                  .join('; ')
                  .slice(0, 200)})`,
              )
              // a fix that conflicts is left out (it goes back to its PR's agent): never the push waiting on an agent
              outcomes.push(...(await applyFixes(git, dir, fixes[i])))
            },
          },
        )
      })
      // pushed (or nothing to push): the ledger says what happened to each fix
      const at = new Date().toISOString()
      for (const o of outcomes) {
        const f = state.fixes?.[o.id]
        if (f) Object.assign(f, { state: o.state, endedAt: at, ...(o.why && { why: o.why }) })
      }
      const landedIn = chain
        .filter((_, i) => fixes[i].some((f) => outcomes.find((o) => o.id === f.id)?.state === 'landed'))
        .map((p) => `#${p.number}`)
      const spent = outcomes.filter((o) => o.state === 'spent').length,
        failed = outcomes.filter((o) => o.state === 'failed')
      return [
        landedIn.length ? `landed the fixes of ${landedIn.join(', ')}` : 'no fix needed landing',
        spent && `${spent} already in`,
        failed.length && `${failed.length} left out (back to their PR's agent): ${failed[0].why}`,
        r,
      ]
        .filter(Boolean)
        .join('; ')
    },
    [...others.map((p) => p.id), ...mirror],
  ).then((op) => {
    for (const p of others) ops.set(p.id, { ...op })
    save()
    bus.emit('change')
    return op
  })
}

const RESOLVE_MERGE =
  'A git merge in this directory stopped on conflicts: the branch below this one in a stack moved, and this branch ' +
  'is taking its new commits in. Resolve them: keep the intent of both sides, `git add` the files, and `git commit --no-edit`. ' +
  'Do not push, do not run `git merge --abort`, and do not change anything beyond the conflicts. To keep one side of a file, edit the file ' +
  'and remove the conflict markers: `git checkout --ours/--theirs` is refused here. End with one line per conflict you resolved.'

// an agent that ends its turn with the rebase still open (Codex often stops after saying what it will do) gets another
// go from where it is; only one that makes no progress over several goes fails the land
const TRIES = 5
const AGAIN =
  '\n\nAn earlier go ended with this still in progress: carry on from where it is (`git status` says), resolve what is left and continue until it finishes. Do the work now, in this turn.'
/** Hand a stopped rebase (or merge) to a lean agent: files and git only, nothing else. Goes again while it is still open;
 *  throws when several goes leave it stuck. */
async function resolveConflicts(dir: string, feedId: string, log: Log, how: 'rebase' | 'merge' = 'rebase') {
  for (let i = 0; ; i++) {
    const errs: string[] = []
    const r = await resolveOnce(dir, feedId, log, how, i ? AGAIN : '', errs)
    if (r === 'done') return
    // classified before it goes again: only a conflict is worth another go (errors.ts). What the agent's own commands
    // failed with, and whether git can write here at all: a .git it couldn't write to went to the agent five times as a
    // conflict ("could not resolve the conflicts in 5 goes") before anyone looked
    const d = r === 'signed-out' ? undefined : retryOrStop([...errs, await cantWrite(dir)].join('\n'))
    if (d && !d.retry) {
      await sh('git', [how, '--abort'], dir).catch(() => {})
      throw new Classed(d, `${d.why}; nothing was pushed`)
    }
    if (r === 'signed-out' || i + 1 >= TRIES) {
      await sh('git', [how, '--abort'], dir).catch(() => {})
      throw new Error(
        r === 'signed-out'
          ? "the agent couldn't sign in to Claude, so the conflicts are as they were; nothing was pushed. Sign in again under Settings → Connections, then rerun"
          : `the agent could not resolve the conflicts in ${TRIES} goes; nothing was pushed`,
      )
    }
    log({ kind: 'event', text: `The conflicts aren't resolved yet: the agent goes again (${i + 2} of ${TRIES})` })
  }
}
/** Can git write an object here? '' when it can, else its own words. A new object each time: one it already has is never written. */
const cantWrite = (dir: string) => {
  const p = run('git', ['hash-object', '-w', '--stdin'], { cwd: dir, timeout: 30_000 })
  p.child.stdin?.end(`concierge write probe ${Date.now()} ${Math.random()}\n`)
  return p.then(
    () => '',
    (e: Error & { stderr?: string }) => String(e.stderr || e.message),
  )
}
/** A git step that may stop on a conflict (false): any other kind of failure in its words is thrown as what it is, never handed on as a conflict. */
const orConflict = (e: Error & { stderr?: string }): false => {
  const c = classify(String(e.stderr || e.message))
  if (c.kind !== 'conflict' && c.kind !== 'unknown') throw new Classed(c, `${c.why}; nothing was pushed`)
  return false
}
function resolveOnce(
  dir: string,
  feedId: string,
  log: Log,
  how: 'rebase' | 'merge',
  extra: string,
  errs: string[] = [],
) {
  return new Promise<'done' | 'stuck' | 'signed-out'>((resolve, reject) => {
    const provider = providerFor('review') // conflicts are a code reader's work
    // ponytail: $15 a stop covers porting a big commit onto rewritten code; one that needs more fails, nothing pushed
    const child = spawnAgent(
      provider,
      [
        '-p',
        (how === 'merge' ? RESOLVE_MERGE : RESOLVE) + extra,
        '--output-format',
        'stream-json',
        '--verbose',
        '--max-budget-usd',
        '15',
        ...reach({
          purpose: 'chore',
          provider,
          allowed: ['Read', 'Edit', 'Grep', 'Glob', 'Bash(git:*)', 'Bash(GIT_EDITOR=true git:*)'],
        }),
      ],
      { cwd: dir, env: { ...process.env, ...STAT_SAFE_ENV }, purpose: 'chore' },
    )
    children.set(`${feedId}:rebase`, child) // counts as a running job, so a restart waits for it
    let buf = '',
      signedOut = false
    child.stdout.on('data', (c: Buffer) => {
      buf += c
      const lines = buf.split('\n')
      buf = lines.pop()!
      for (const l of lines) {
        if (l.includes('"type":"result"')) {
          const r = JSON.parse(l)
          if (r.total_cost_usd || r.usage) {
            addSpend(r.total_cost_usd ?? 0, provider, tokensOf(r))
            save()
            bus.emit('health')
          }
        }
        if (!signedOut && authFailed(l)) {
          signedOut = true
          void checkClaudeAuth()
        }
        for (const a of parseLine(l))
          if (a.kind !== 'section') {
            log(a)
            if (a.kind === 'error') errs.push(a.text.slice(0, 2000))
          } // its reads, edits, git calls and final note, as it goes (a command of its own that failed is kept: what stopped it)
      }
    })
    child.on('error', reject)
    child.on('close', async () => {
      children.delete(`${feedId}:rebase`)
      // a worktree's .git is a file: ask git where its rebase state lives
      const paths = await Promise.all(
        (how === 'merge' ? ['MERGE_HEAD'] : ['rebase-merge', 'rebase-apply']).map((d) =>
          sh('git', ['rev-parse', '--git-path', d], dir).catch(() => ''),
        ),
      )
      const stuck = paths.some((x) => x && existsSync(resolvePath(dir, x)))
      resolve(!stuck ? 'done' : signedOut ? 'signed-out' : 'stuck')
    })
  })
}

/**
 * What to do with your own copy of a branch the rebase just moved on GitHub: follow it when nothing of yours would be
 * lost (it was at the old tip, or behind it), else leave it. Checked out somewhere: moved in place, keeping your edits.
 */
export function localMove(o: {
  exists: boolean
  atOld: boolean
  behindOld: boolean
  checkedOut: boolean
}): 'none' | 'ref' | 'checkout' | 'keep' {
  if (!o.exists) return 'none'
  if (!o.atOld && !o.behindOld) return 'keep' // it has commits GitHub never had: yours to sort out
  return o.checkedOut ? 'checkout' : 'ref'
}

async function syncLocal(
  repo: string,
  moved: { branch: string; from: string; to: string }[],
  git: (args: string[], cwd?: string) => Promise<string>,
  log: Log,
) {
  // which worktree (your main checkout included) has each branch checked out
  const where = new Map<string, string>()
  let wt = ''
  for (const l of (await git(['worktree', 'list', '--porcelain']).catch(() => '')).split('\n')) {
    if (l.startsWith('worktree ')) wt = l.slice(9)
    if (l.startsWith('branch refs/heads/')) where.set(l.slice(18), wt)
  }
  for (const m of moved) {
    const local = await git(['rev-parse', '-q', '--verify', `refs/heads/${m.branch}`]).catch(() => '')
    if (local === m.to) continue // already there
    // behind the old tip, or any tip GitHub had before (an earlier rebase): every commit on it was pushed, nothing is lost
    const behindOld =
      !!local &&
      ((await git(['merge-base', '--is-ancestor', local, m.from]).then(
        () => true,
        () => false,
      )) ||
        (await git(['reflog', 'show', '--format=%H', `refs/remotes/origin/${m.branch}`]).catch(() => ''))
          .split('\n')
          .includes(local))
    const how = localMove({ exists: !!local, atOld: local === m.from, behindOld, checkedOut: where.has(m.branch) })
    if (how === 'ref') await git(['update-ref', `refs/heads/${m.branch}`, m.to, local])
    if (how === 'checkout') {
      // --keep refuses rather than overwrite uncommitted edits to files the move touches
      const ok = await git(['reset', '-q', '--keep', m.to], where.get(m.branch)).then(
        () => true,
        () => false,
      )
      if (!ok) {
        log({
          kind: 'text',
          text: `Your local ${m.branch} has uncommitted changes in files the rebase moved; left as is. Commit or stash, then: git reset --keep origin/${m.branch}`,
        })
        continue
      }
    }
    if (how === 'keep')
      log({
        kind: 'text',
        text: `Your local ${m.branch} has commits that are not on GitHub; left as is. To follow the rebase: git rebase --onto origin/${m.branch} ${m.from} ${m.branch}`,
      })
    else if (how !== 'none') log({ kind: 'text', text: `Your local ${m.branch} now matches the rebased one` })
  }
}

/**
 * gh stack keeps its own record of each branch's head and base (.git/gh-stack); after a rebase elsewhere it points at
 * commits the branches no longer contain and `gh stack sync` gives up ("could not determine the previous base").
 * Write in the new heads and bases (atomically). Left alone when gh stack isn't used.
 */
async function syncGhStack(
  repo: string,
  chain: { base: string; head: string }[],
  fresh: string[],
  git: (args: string[], cwd?: string) => Promise<string>,
  log: Log,
) {
  const dir = await git(['rev-parse', '--path-format=absolute', '--git-common-dir']).catch(() => '')
  const file = join(dir, 'gh-stack')
  // (its lock files stay on disk between runs, empty: their presence doesn't mean gh stack is busy)
  if (!dir || !existsSync(file)) return
  const d = JSON.parse(readFileSync(file, 'utf8')) as {
    stacks: { branches: { branch: string; head: string; base: string }[] }[]
  }
  let changed = 0
  for (const [i, p] of chain.entries()) {
    // the bottom sits on its base branch where the rebase put it; each next one on the branch below
    const base = i === 0 ? await git(['merge-base', fresh[0], `origin/${p.base}`]).catch(() => '') : fresh[i - 1]
    for (const s of d.stacks)
      for (const b of s.branches) {
        if (b.branch !== p.head || !base || (b.head === fresh[i] && b.base === base)) continue
        b.head = fresh[i]
        b.base = base
        changed++
      }
  }
  if (!changed) return
  writeFileSync(`${file}.tmp`, JSON.stringify(d, null, 2))
  renameSync(`${file}.tmp`, file)
  log({
    kind: 'text',
    text: `gh stack's record of the stack updated (${changed} branch${changed === 1 ? '' : 'es'}), so gh stack sync works again`,
  })
}

/**
 * The cascade itself: in a detached worktree at `dir`, rebase the bottom of `chain` onto origin/<its base> and each
 * next one onto the new tip below it (only its own commits move), then push every moved branch atomically with lease.
 */
// phase: where each PR of the chain is (queued, rebasing, resolving, rebased, pushing, landed), for the page
export async function rebaseChain(
  repo: string,
  dir: string,
  chain: { number: number; base: string; head: string }[],
  onConflict: (n: number) => Promise<void>,
  log: Log = () => {},
  phase: (i: number, s: string) => void = () => {},
  keepBottom = false,
  push = true,
) {
  const all = (s: string) => chain.forEach((_, i) => phase(i, s))
  all('queued')
  const git = (args: string[], cwd = repo) => step(log, 'git', cwd === dir ? [...STAT_SAFE, ...args] : args, cwd)
  await git(['fetch', '-q', 'origin', ...new Set(chain.flatMap((p) => [p.base, p.head]))])
  const old = await Promise.all(chain.map((p) => git(['rev-parse', `origin/${p.head}`])))
  const isAnc = (a: string, b: string) =>
    git(['merge-base', '--is-ancestor', a, b]).then(
      () => true,
      () => false,
    )
  // a pure restack: Publish lands fixes from the ledger (landStack), never from here
  const tip = old
  if (inPool(dir)) {
    await abortStopped(git, dir)
    await git(['checkout', '-q', '-f', '--detach', old[0]], dir)
  } else {
    mkdirSync(dirname(dir), { recursive: true })
    await clearWorktree(git, dir)
    await git(['worktree', 'add', '-q', '--detach', dir, old[0]])
  }
  try {
    let fresh: string[] = []
    // one rebase at the tip: when each branch sits on the one below it (a restacked stack does), rebasing the top onto the
    // base with --update-refs moves every branch in between in the same pass: one checkout, each conflict met once, not
    // once per branch. Otherwise, branch by branch below
    const linear =
      chain.length > 2 && (await Promise.all(chain.slice(1).map((_, i) => isAnc(tip[i], tip[i + 1])))).every(Boolean)
    if (linear) fresh = await oneRebase()
    async function oneRebase() {
      const names = chain.map((_, i) => `concierge-land/${chain[0].number}/${i}`),
        base = `origin/${chain[0].base}`
      try {
        for (const [i, n] of names.entries()) await git(['branch', '-f', n, tip[i]])
        await git(['checkout', '-q', names.at(-1)!], dir)
        log({ kind: 'text', text: `Rebasing all ${chain.length} in one pass at the tip, #${chain.at(-1)!.number}` })
        all('rebasing')
        let ok = await git(['-c', 'core.editor=true', 'rebase', '--update-refs', '--onto', base, base], dir).then(
          () => true,
          orConflict,
        )
        for (
          let tries = 0;
          !ok && tries < 3 && !(await git(['diff', '--name-only', '--diff-filter=U'], dir).catch(() => 'x')).trim();
          tries++
        ) {
          await git(['update-index', '-q', '--refresh'], dir).catch(() => {})
          ok = await git(['-c', 'core.editor=true', 'rebase', '--continue'], dir).then(() => true, orConflict)
        }
        if (!ok) {
          phase(chain.length - 1, 'resolving')
          await onConflict(chain.at(-1)!.number)
        }
        const out = await Promise.all(names.map((n) => git(['rev-parse', n])))
        // the result must be a chain on the new base, or nothing is pushed
        if (
          !(await isAnc(base, out[0])) ||
          !(await Promise.all(out.slice(1).map((o, i) => isAnc(out[i], o)))).every(Boolean)
        )
          throw new Error('the one-pass rebase did not leave a chain on the base; nothing was pushed')
        for (const [i, p] of chain.entries()) {
          log({ kind: 'text', text: `#${p.number} ${out[i] === old[i] ? 'already on its base' : 'rebased'}` })
          phase(i, out[i] === old[i] ? 'unchanged' : 'rebased')
        }
        return out
      } finally {
        await git(['checkout', '-q', '--detach'], dir).catch(() => {})
        for (const n of names) await git(['branch', '-D', n]).catch(() => {})
      }
    }
    if (!linear)
      for (const [i, p] of chain.entries()) {
        phase(i, 'rebasing')
        await git(['checkout', '-q', '--detach', tip[i]], dir)
        const onto = i === 0 ? (keepBottom ? old[0] : `origin/${p.base}`) : fresh[i - 1]
        // its own commits start where it was built: the PR below as on GitHub, or (restacked) that PR's side branch
        // (a PR beside the line, being straightened: from its own base on GitHub, the PR whose branch it sits on)
        const below = chain.findIndex((x) => x.head === p.base)
        const upstream =
          i === 0 ? (keepBottom ? old[0] : `origin/${p.base}`) : old[below >= 0 && below < i ? below : i - 1]
        let ok = await git(['-c', 'core.editor=true', 'rebase', '--onto', onto, upstream], dir).then(
          () => true,
          orConflict,
        )
        // stopped with nothing actually conflicted: a stale view of the files, not a conflict. Refresh and go on, a few times.
        for (
          let tries = 0;
          !ok && tries < 3 && !(await git(['diff', '--name-only', '--diff-filter=U'], dir).catch(() => 'x')).trim();
          tries++
        ) {
          log({
            kind: 'text',
            text: `#${p.number}: git stopped without a conflict; refreshing its view of the files and continuing`,
          })
          await git(['update-index', '-q', '--refresh'], dir).catch(() => {})
          ok = await git(['-c', 'core.editor=true', 'rebase', '--continue'], dir).then(() => true, orConflict)
        }
        if (!ok) {
          phase(i, 'resolving')
          await onConflict(p.number)
        }
        // whatever happened above, the result must sit on its new base, or nothing is pushed
        if (
          !(await git(['merge-base', '--is-ancestor', onto, 'HEAD'], dir).then(
            () => true,
            () => false,
          ))
        )
          throw new Error(`#${p.number} did not end up on its base; nothing was pushed`)
        fresh.push(await git(['rev-parse', 'HEAD'], dir))
        phase(i, fresh[i] === old[i] ? 'unchanged' : 'rebased')
        log({
          kind: 'text',
          text: `#${p.number} ${fresh[i] === old[i] ? 'already on its base' : `rebased onto ${i === 0 ? `origin/${p.base}` : `#${chain[i - 1].number}`}`}`,
        })
      }
    const moved = chain.flatMap((p, i) => (fresh[i] !== old[i] ? [{ p, from: old[i], to: fresh[i] }] : []))
    if (moved.length && !push) {
      // held: the rebased commits stay in the clone under a ref of their own, and Publish pushes them (landStack starts from them)
      for (const m of moved) {
        await git(['update-ref', `refs/concierge/rebased/${m.p.number}`, m.to])
        for (const x of Object.values(state.prs))
          if (config.repos[x.repo] === repo && x.number === m.p.number) x.rebased = { from: m.from, to: m.to }
      }
      save()
    } else if (moved.length) {
      all('pushing')
      await git([
        'push',
        '-q',
        '--atomic',
        'origin',
        ...moved.map((m) => `--force-with-lease=refs/heads/${m.p.head}:${m.from}`),
        ...moved.map((m) => `${m.to}:refs/heads/${m.p.head}`),
      ])
      movedTo(repo, moved)
    }
    all('landed')
    // your checkout follows GitHub even when nothing moved now (an earlier rebase may have left it behind)
    await syncLocal(
      repo,
      chain.map((p, i) => ({ branch: p.head, from: old[i], to: fresh[i] })),
      git,
      log,
    )
    await syncGhStack(repo, chain, fresh, git, log)
    // where each branch was: a port you'd rather not keep goes back with git push --force-with-lease origin <old>:<branch>
    if (moved.length && !push)
      return `rebased here, not pushed yet: ${moved.map((m) => `#${m.p.number}`).join(', ')}. Publish pushes ${moved.length === 1 ? 'it' : 'them'}`
    return moved.length
      ? `rebased and pushed ${moved.map((m) => `#${m.p.number} (was ${m.from.slice(0, 9)})`).join(', ')}`
      : 'already up to date'
  } finally {
    if (!inPool(dir)) await git(['worktree', 'remove', '--force', dir]).catch(() => {})
  }
}

/** Has anyone reviewed this PR? Then its history is someone's reference point: it takes new commits by merge, never a rewrite. */
export const reviewed = (p: Pick<Pr, 'seenReviews' | 'reviewDecision'>) =>
  (p.seenReviews?.length ?? 0) > 0 || p.reviewDecision === 'APPROVED' || p.reviewDecision === 'CHANGES_REQUESTED'

/**
 * After a push into a stack: every branch above the one that moved must contain the new tip below it. The bottom
 * stays where it is. A reviewed PR merges the branch below in (a plain fast-forward push, so its reviewers keep their
 * history); one nobody reviewed yet is rebased onto it. Works in a detached throwaway worktree, then pushes every moved
 * branch in one atomic push with lease, and brings your checkout and gh stack's record along.
 */
// apply: Publish's step on a PR once it has the branch below (landStack): its pending fixes go on top
export async function alignChain(
  repo: string,
  dir: string,
  chain: { number: number; base: string; head: string; merge: boolean }[],
  onConflict: (n: number, how: 'rebase' | 'merge') => Promise<void>,
  log: Log = () => {},
  apply?: { has: (i: number) => boolean; go: (i: number) => Promise<void> },
) {
  const git = (args: string[], cwd = repo) => step(log, 'git', cwd === dir ? [...STAT_SAFE, ...args] : args, cwd)
  const contains = (a: string, b: string) =>
    git(['merge-base', '--is-ancestor', a, b], dir).then(
      () => true,
      () => false,
    )
  await git(['fetch', '-q', 'origin', ...new Set(chain.map((p) => p.head))])
  const old = await Promise.all(chain.map((p) => git(['rev-parse', `origin/${p.head}`])))
  if (inPool(dir)) {
    await abortStopped(git, dir)
    await git(['checkout', '-q', '-f', '--detach', old[0]], dir)
  } else {
    mkdirSync(dirname(dir), { recursive: true })
    await clearWorktree(git, dir)
    await git(['worktree', 'add', '-q', '--detach', dir, old[0]])
  }
  try {
    const fresh: string[] = []
    for (const [i, p] of chain.entries()) {
      const below = fresh[i - 1],
        fixes = !!apply?.has(i)
      const settled = i === 0 || (await contains(below, old[i]))
      if (settled && !fixes) {
        fresh.push(old[i])
        continue
      }
      await git(['checkout', '-q', '--detach', old[i]], dir)
      if (settled) {
        await apply!.go(i)
        fresh.push(await git(['rev-parse', 'HEAD'], dir))
        continue
      }
      const how = p.merge ? 'merge' : 'rebase'
      // where this branch's own commits start: the tip of the branch below from before it moved. Moved in this run: its
      // old tip. Moved before (the push that started this): the remote's reflog knows its earlier tip (--fork-point).
      // A plain merge-base would reach back past the old copies of the commits below and replay them on their new copies.
      const from = async () =>
        fresh[i - 1] !== old[i - 1]
          ? old[i - 1]
          : (await git(['merge-base', '--fork-point', `refs/remotes/origin/${chain[i - 1].head}`, old[i]]).catch(
              () => '',
            )) || (await git(['merge-base', old[i], below], dir))
      // (a merge's message is the one git writes itself, which commit linters let through)
      const ok = await (
        p.merge
          ? git(
              [
                '-c',
                'core.editor=true',
                'merge',
                '--no-ff',
                '--no-edit',
                '-m',
                `Merge branch '${chain[i - 1].head}' into ${p.head}`,
                below,
              ],
              dir,
            )
          : git(['-c', 'core.editor=true', 'rebase', '--onto', below, await from()], dir)
      ).then(() => true, orConflict)
      if (!ok) await onConflict(p.number, how)
      if (!(await contains(below, 'HEAD')))
        throw new Error(`#${p.number} did not end up with the branch below it; nothing was pushed`)
      if (fixes) await apply!.go(i)
      fresh.push(await git(['rev-parse', 'HEAD'], dir))
      log({
        kind: 'text',
        text: `#${p.number} ${p.merge ? 'merged' : 'rebased onto'} #${chain[i - 1].number}${p.merge ? ' in (it has reviews, so its history stays)' : ' (nobody reviewed it yet)'}`,
      })
    }
    const moved = chain.flatMap((p, i) => (fresh[i] !== old[i] ? [{ p, from: old[i], to: fresh[i] }] : []))
    if (moved.length) {
      await git([
        'push',
        '-q',
        '--atomic',
        'origin',
        ...moved.map((m) => `--force-with-lease=refs/heads/${m.p.head}:${m.from}`),
        ...moved.map((m) => `${m.to}:refs/heads/${m.p.head}`),
      ])
      movedTo(repo, moved)
    }
    // your local branches follow before it returns (a ref move each); gh stack's record (network) after
    await syncLocal(
      repo,
      chain.map((p, i) => ({ branch: p.head, from: old[i], to: fresh[i] })),
      git,
      log,
    )
    void syncGhStack(repo, chain, fresh, git, log).catch(() => {})
    return moved.length
      ? `${moved.map((m) => `#${m.p.number}`).join(', ')} now ${moved.length === 1 ? 'has' : 'have'} the branch below`
      : 'already aligned'
  } finally {
    if (!inPool(dir)) await git(['worktree', 'remove', '--force', dir]).catch(() => {})
  }
}

// whether the pipeline lets the align move a stack (index.ts sets it: pipeline.ts alignable, on a fresh look at its side
// branches). Until it is set, nothing aligns
let mayAlign: (chain: Pr[]) => Promise<boolean> = async () => false
export const setAlignGate = (f: (chain: Pr[]) => Promise<boolean>) => {
  mayAlign = f
}

// a stack whose alignment failed is not tried again on the same heads: something has to move first
const alignTried = new Map<string, string>()

/**
 * Keep your stacks aligned: a stack of yours (every PR in it yours) with a branch behind the one below it, and no agent
 * or tool at work on any of it, is aligned now. Called after each poll's behind check.
 */
export function alignStacks(prs: Pr[]) {
  const done = new Set<string>()
  for (const p of prs) {
    const stack = p.behindBase && checkedOut(p.repo) ? myStack(p) : undefined
    const key = stack && `${p.repo}:${stack[0].number}`
    if (!stack || !key || done.has(key)) continue
    done.add(key)
    const chain = stack.map(tracked).filter((x): x is Pr => !!x && !x.closed)
    if (chain.length !== stack.length || chain.some(busy)) continue
    const heads = chain.map((x) => x.headSha).join()
    if (alignTried.get(key) === heads) continue
    // an align force-pushes: while publishing is off it waits (shown as waiting, tried again on a later poll once it is on)
    if (!mayAuto(`align:${key}`, `aligning the stack ${key} after a push`)) continue
    alignTried.set(key, heads)
    // the pipeline decides (pipeline.ts): a stack Drive moves, or with fixes waiting on side branches, is Publish's land's
    const top = chain.at(-1)!
    const others = chain.slice(0, -1).map((x) => x.id)
    void mayAlign(chain).then((may) =>
      !may
        ? undefined
        : track(
            top,
            'align-stack',
            'Aligning the stack after a push',
            (log) =>
              pooled(config.repos[top.repo], chain, (dir) =>
                alignChain(
                  config.repos[top.repo],
                  dir,
                  // always a rebase, never a merge commit, reviewed or not: the person's rule for every branch (gh stack's way)
                  chain.map((x) => ({ number: x.number, base: x.base, head: x.head, merge: false })),
                  (n, how) => {
                    log({ kind: 'text', text: `#${n} has conflicts: the agent is resolving them` })
                    return resolveConflicts(dir, top.id, log, how)
                  },
                  log,
                ),
              ),
            others,
          ).then(() => {
            save()
            bus.emit('change')
          }),
    )
  }
}

/**
 * What a chain of PRs built on each other needs on GitHub's side: nothing when GitHub lists them all in one stack;
 * `link` when some aren't in any stack and the rest are in one at most, and every PR is yours (clear-cut); `ask`
 * otherwise (someone else's PR in it, or two stacks). `wait` until each one's GitHub stack has been read.
 */
export function stackLink(chain: Pick<Pr, 'ghStack'>[], allMine: boolean): 'ok' | 'link' | 'ask' | 'wait' {
  if (chain.some((p) => p.ghStack === undefined)) return 'wait'
  const stacks = new Set(chain.flatMap((p) => (p.ghStack ? [p.ghStack.number] : [])))
  if (chain.every((p) => p.ghStack) && stacks.size === 1) return 'ok'
  if (!chain.some((p) => !p.ghStack)) return 'ask' // every one is in a stack, just not the same one
  return allMine && stacks.size <= 1 ? 'link' : 'ask'
}

/** The PRs of a tree that grew from one bottom (two PRs on one base): yours, open, ordered into one line by number
 *  (ADRs, opened first, then the builds). ponytail: by number; a hand-picked order when a tree needs one. */
export function treeOf(p: Pr): Pr[] {
  const bottom = p.stack?.[0]?.number
  if (!bottom) return []
  return Object.values(state.prs)
    .filter((x) => x.repo === p.repo && x.mine && !x.closed && x.stack?.[0]?.number === bottom)
    .sort((a, b) => a.number - b.number)
}
export const isTree = (line: Pr[]) => line.slice(1).some((x, i) => x.base !== line[i].head)

/** Straighten a tree into one line: each PR rebased onto the one before it (the bottom stays), pushed with lease in one
 *  atomic push, each PR's base set to the one below on GitHub, then the line linked as one stack. You confirmed it. */
const straighten = (line: Pr[], mirror: string[]) =>
  track(
    line.at(-1)!,
    'straighten-stack',
    `Restack into one line (${line.length})`,
    async (log) => {
      const repo = config.repos[line[0].repo],
        top = line.at(-1)!
      const r = await pooled(repo, line, (d) =>
        rebaseChain(
          repo,
          d,
          line,
          (n) => {
            log({ kind: 'text', text: `#${n} has conflicts: the agent is resolving them` })
            return resolveConflicts(d, top.id, log)
          },
          log,
          () => {},
          true,
        ),
      )
      for (const [i, x] of line.entries())
        if (i && x.base !== line[i - 1].head) {
          await step(log, 'gh', ['pr', 'edit', String(x.number), '-R', x.repo, '--base', line[i - 1].head])
          x.base = line[i - 1].head
        }
      await step(log, 'gh', ['stack', 'link', ...line.map((x) => String(x.number))], repo)
      for (const x of line) {
        restack(x.id)
        x.unlinked = false
      }
      return `${r}; ${line.map((x) => `#${x.number}`).join(' → ')} are one stack`
    },
    [...line.slice(0, -1).map((x) => x.id), ...mirror],
  )

const linkTried = new Map<string, string>()
const linkChain = (top: Pr, chain: Pr[], label: string) =>
  track(
    top,
    'link-stack',
    label,
    async (log) => {
      // PR numbers, bottom to top: gh stack adds the missing ones to the stack (creating it when there is none) and never removes any
      await step(log, 'gh', ['stack', 'link', ...chain.map((x) => String(x.number))], config.repos[top.repo])
      for (const x of chain) {
        restack(x.id)
        x.unlinked = false
      } // read the stack again on the next sync
      return `${chain.map((x) => `#${x.number}`).join(', ')} are one stack on GitHub`
    },
    chain.slice(0, -1).map((x) => x.id),
  )

/**
 * Your PRs built on each other that GitHub doesn't list as one stack: linked now when it is clear-cut, else marked
 * `unlinked` (an alert and a "Link into stack" action). Returns the ones newly marked. Called after each poll.
 */
export function linkStacks(prs: Pr[]): Pr[] {
  const asked: Pr[] = [],
    done = new Set<string>()
  for (const p of prs) {
    if (!p.mine || p.closed || !p.stack || !config.repos[p.repo]) continue
    const key = `${p.repo}:${p.stack[0].number}`
    if (done.has(key)) continue
    done.add(key)
    const chain = p.stack.map(tracked).filter((x): x is Pr => !!x && !x.closed)
    if (chain.length !== p.stack.length) continue
    const need = stackLink(chain, !!myStack(p))
    if (need === 'ok') for (const x of chain) x.unlinked = false // linked since, here or elsewhere
    if (need === 'ask') {
      for (const x of chain)
        if (!x.ghStack && !x.unlinked) {
          x.unlinked = true
          asked.push(x)
        }
    }
    if (need !== 'link' || chain.some(busy) || !checkedOut(p.repo)) continue // linking runs in the checkout
    const heads = chain.map((x) => x.number).join()
    if (linkTried.get(key) === heads) continue
    // linking writes to GitHub: while publishing is off it is offered (Link into stack, your click) instead of done
    if (!mayAuto(`link:${key}`, `linking the stack ${key} on GitHub`)) {
      for (const x of chain)
        if (!x.ghStack && !x.unlinked) {
          x.unlinked = true
          asked.push(x)
        }
      continue
    }
    linkTried.set(key, heads)
    void linkChain(chain.at(-1)!, chain, 'Linking the stack on GitHub').then(() => {
      save()
      bus.emit('change')
    })
  }
  return asked
}

/**
 * Your checkout follows GitHub for these PRs' branches when it is only behind (nothing of yours would be lost): after
 * an agent pushed from its worktree, and when Concierge starts on a machine (its clones are its own).
 */
export async function followRemote(prs: Pr[]) {
  for (const repo of new Set(prs.map((p) => p.repo))) {
    const dir = config.repos[repo],
      mine = prs.filter((p) => p.repo === repo && p.mine && !p.closed)
    if (!checkedOut(repo) || !mine.length) continue
    const git = (args: string[], cwd = dir) => sh('git', args, cwd)
    if (
      !(await git(['fetch', '-q', 'origin', ...new Set(mine.map((p) => p.head))]).then(
        () => true,
        () => false,
      ))
    )
      continue
    const behind: { branch: string; from: string; to: string }[] = []
    for (const p of mine) {
      const local = await git(['rev-parse', '-q', '--verify', `refs/heads/${p.head}`]).catch(() => ''),
        tip = await git(['rev-parse', `origin/${p.head}`]).catch(() => '')
      if (
        local &&
        tip &&
        local !== tip &&
        (await git(['merge-base', '--is-ancestor', local, tip]).then(
          () => true,
          () => false,
        ))
      )
        behind.push({ branch: p.head, from: local, to: tip })
    }
    // what moved is told in that PR's activity, without the git calls
    const log: Log = (a) => {
      if (a.kind === 'tool') return
      const p = mine.find((x) => a.text.includes(` ${x.head} `))
      if (p) note(p.id, { at: new Date().toISOString(), ...a })
    }
    if (behind.length) await syncLocal(dir, behind, git, log)
  }
}

/**
 * Your stacked PRs whose base (the PR below) moved past them, after a push or a rebase down the stack: marked, never
 * pushed for you. One fetch per repo; the bottom PR (on the default branch) is never marked.
 */
export async function markBehind(prs: Pr[]) {
  const stacked = prs.filter(
    (p) => p.mine && !p.closed && p.stack && p.stack[0].number !== p.number && checkedOut(p.repo),
  )
  for (const repo of new Set(stacked.map((p) => p.repo))) {
    const dir = config.repos[repo],
      mine = stacked.filter((p) => p.repo === repo)
    const ok = await sh('git', ['fetch', '-q', 'origin', ...new Set(mine.flatMap((p) => [p.base, p.head]))], dir).then(
      () => true,
      () => false,
    )
    if (!ok) continue
    for (const p of mine) {
      p.behindBase = !(await sh(
        'git',
        ['merge-base', '--is-ancestor', `origin/${p.base}`, `origin/${p.head}`],
        dir,
      ).then(
        () => true,
        () => false,
      ))
      // a rebase onto the moved base is coming: say now, before any agent starts, whether it will conflict
      const guess = p.behindBase ? await predictConflict(dir, `origin/${p.head}`, `origin/${p.base}`) : undefined
      p.predictedConflict = guess && 'files' in guess ? guess.files : undefined
    }
  }
  for (const p of prs)
    if (!stacked.includes(p)) {
      p.behindBase = false
      p.predictedConflict = undefined
    }
}
