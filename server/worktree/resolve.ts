// A conflict a rebase stopped on, settled by an agent: files and git only. It resolves and stages; Concierge continues.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Log } from '../actions.ts'
import { onText } from '../chunks.ts'
import { authFailed, checkClaudeAuth } from '../claudeLogin.ts'
import { Classed, retryOrStop } from '../errors.ts'
import { reach } from '../launch.ts'
import { forWork } from '../launches.ts'
import { providerFor, spawnAgent, tokensOf } from '../providers.ts'
import { bus, children, parseLine } from '../runner.ts'
import { addSpend, save } from '../store.ts'

const run = promisify(execFile)
// Docker's file sharing on a Mac reports inode and ctime inconsistently, so git takes a clean file for a changed one
// ("Your local changes would be overwritten"). In rebase worktrees, compare only mtime and size, which it reports reliably.
// No hooks either: the repo's commit hooks (husky) guard commits someone writes, and need an install a throwaway
// worktree never has; a rebase or a merge here only moves commits that were already made, so it runs without them.
const STAT_SAFE_ENV = {
  GIT_CONFIG_COUNT: '3',
  GIT_CONFIG_KEY_0: 'core.checkStat',
  GIT_CONFIG_VALUE_0: 'minimal',
  GIT_CONFIG_KEY_1: 'core.trustctime',
  GIT_CONFIG_VALUE_1: 'false',
  GIT_CONFIG_KEY_2: 'core.hooksPath',
  GIT_CONFIG_VALUE_2: '/dev/null',
}

// gh stack rebase owns the rebase: the agent resolves the files and stages them, Concierge continues (GIT_EDITOR=true gh stack rebase --continue)
const RESOLVE_STACK =
  'A git rebase in this directory stopped on conflicts: it is one branch of a stack being rebased, and the branch below it moved. ' +
  "Resolve the conflicted files: keep the intent of both sides (this branch's change must still do what it did) and `git add` them. " +
  'Do not run `git rebase --continue`, `--skip` or `--abort`, do not commit, do not push, and do not change anything beyond the conflicts: ' +
  'the tool that started the rebase continues it. To keep one side of a file, edit the file and remove the conflict markers: ' +
  '`git checkout --ours/--theirs` is refused here. When the branch below rewrote the code a commit changed, resolving means porting that ' +
  "commit's change onto the new code: do what the commit did, the way the new code does things, and no more. End with one line per conflict " +
  'you resolved, and one line starting PORTED <short sha>: per commit you had to port, saying what it does now and what you could not check.\n\n'
// an agent that ends its turn with the rebase still open (Codex often stops after saying what it will do) gets another
// go from where it is; only one that makes no progress over several goes fails the land
const TRIES = 5
const AGAIN =
  '\n\nAn earlier go ended with this still in progress: carry on from where it is (`git status` says), resolve what is left and continue until it finishes. Do the work now, in this turn.'
/** Hand a stopped rebase to a lean agent: files and git only, nothing else. Goes again while it is still open;
 *  throws when several goes leave it stuck. */
export async function resolveConflicts(dir: string, feedId: string, log: Log) {
  for (let i = 0; ; i++) {
    const errs: string[] = []
    const r = await resolveOnce(dir, feedId, log, i ? AGAIN : '', errs)
    if (r === 'done') return
    // classified before it goes again: only a conflict is worth another go (errors.ts). What the agent's own commands
    // failed with, and whether git can write here at all: a .git it couldn't write to went to the agent five times as a
    // conflict ("could not resolve the conflicts in 5 goes") before anyone looked
    const d = r === 'signed-out' ? undefined : retryOrStop([...errs, await cantWrite(dir)].join('\n'))
    if (d && !d.retry) {
      throw new Classed(d, `${d.why}; nothing was pushed`)
    }
    if (r === 'signed-out' || i + 1 >= TRIES) {
      throw new Error(
        r === 'signed-out'
          ? "the agent couldn't sign in to Claude, so the conflicts are as they were; nothing was pushed. Sign in again under Settings → Accounts, then rerun"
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
function resolveOnce(dir: string, feedId: string, log: Log, extra: string, errs: string[] = []) {
  return new Promise<'done' | 'stuck' | 'signed-out'>((resolve, reject) => {
    const provider = providerFor('review') // conflicts are a code reader's work
    // ponytail: $15 a stop covers porting a big commit onto rewritten code; one that needs more fails, nothing pushed
    const child = forWork({ label: 'Resolving a conflict in a stack' }, () =>
      spawnAgent(
        provider,
        [
          '-p',
          RESOLVE_STACK + extra,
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
      ),
    )
    children.set(`${feedId}:rebase`, child) // counts as a running job, so a restart waits for it
    let buf = '',
      signedOut = false
    onText(child.stdout, (c) => {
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
      // the rebase stays open until Concierge continues it: resolved is no unmerged file left
      const left = await run('git', ['diff', '--name-only', '--diff-filter=U'], { cwd: dir }).then(
        (r) => r.stdout,
        () => 'x',
      )
      const stuck = !!left.trim()
      resolve(!stuck ? 'done' : signedOut ? 'signed-out' : 'stuck')
    })
  })
}
