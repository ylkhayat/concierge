// A conflict a rebase stopped on, settled by an agent: files and git only. It resolves and stages; Concierge continues.
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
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
import { sideBySide, type Clash } from './conflicts.ts'
import { around, keysOf, leftover, recall, remember, stagesOf, type Stages } from './settled.ts'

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
const unmerged = (dir: string) =>
  run('git', ['ls-files', '-u', '-z'], { cwd: dir }).then((r) => stagesOf(r.stdout.split('\0')))
// a lockfile is never merged by hand: it is made again from the package.json as it is now. The lockfile only, no
// packages and no scripts of theirs
const LOCKS: Record<string, string[]> = {
  'pnpm-lock.yaml': ['pnpm', 'install', '--lockfile-only', '--ignore-scripts', '--no-frozen-lockfile'],
  'package-lock.json': ['npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'],
}
/** Settle a stopped rebase, the cheapest way first: a file that was in this same conflict before, as it was settled then
 *  (`memory`: the git folder that keeps them, settled.ts); a lockfile, made again; the rest by a lean agent (files and
 *  git only), again while it is still open. Throws when several goes leave it stuck. */
export async function resolveConflicts(
  dir: string,
  memory: string,
  feedId: string,
  log: Log,
  agent: (dir: string, feedId: string, log: Log) => Promise<void> = byAgent,
) {
  const files = await unmerged(dir),
    keys = keysOf(files)
  const add = (paths: string[]) => run('git', ['--literal-pathspecs', 'add', '-A', '--', ...paths], { cwd: dir })
  const known: string[] = []
  for (const path of [...files.keys()]) {
    const was = recall(memory, keys.get(path))
    if (!was) continue
    await writeFile(join(dir, path), was)
    known.push(path)
    files.delete(path)
  }
  if (known.length) {
    await add(known)
    log({ kind: 'event', text: `Settled the way the same conflict was before, no agent asked: ${known.join(', ')}` })
  }
  /** These by the agent. Remembered when they are the whole answer: nothing else was changed for it. */
  const ask = async (open: Map<string, Stages>) => {
    const paths = [...open.keys()],
      was = around(dir, paths)
    log({ kind: 'text', text: `Conflicts in ${paths.join(', ')}: the agent is resolving them` })
    await agent(dir, feedId, log)
    const text = new Map<string, Buffer>(),
      bad: string[] = []
    for (const [path, x] of open) {
      const now = await readFile(join(dir, path)).catch(() => undefined) // (deleted)
      if (!now) continue
      text.set(path, now)
      const sides = await Promise.all(
        [x[2], x[3]].filter((b) => b !== undefined).map((b) => run('git', ['cat-file', 'blob', b], { cwd: dir })),
      )
      const had = sides.map((r) => r.stdout)
      if (leftover(now.toString(), had)) bad.push(path)
    }
    if (bad.length) throw new Error(`conflict markers were left in ${bad.join(', ')}; nothing was pushed`)
    if (around(dir, paths) !== was) return
    for (const [path, b] of text) {
      const key = keys.get(path)
      if (key) remember(memory, key, b)
    }
  }
  const locks = new Map([...files].filter(([f]) => LOCKS[basename(f)]))
  for (const f of locks.keys()) {
    await run('git', ['checkout', '--ours', '--', f], { cwd: dir }).catch(() => {}) // (deleted below: made anew)
    files.delete(f)
  }
  if (locks.size) await add([...locks.keys()])
  if (files.size) await ask(files)
  for (const [f, stages] of locks) {
    const [cmd, ...args] = LOCKS[basename(f)]
    log({ kind: 'event', text: `${f} is made again from its package.json, not merged` })
    try {
      await run(cmd, args, { cwd: join(dir, dirname(f)), timeout: 300_000, env: { ...process.env, CI: '1' } })
      await add([f])
    } catch (e) {
      // (offline, a version that is nowhere): in conflict again, for the agent
      const why = String((e as { stderr?: string }).stderr || (e as Error).message)
      log({
        kind: 'event',
        text: `${f} could not be made again (${cmd}): ${why.trim().split('\n').slice(-2).join(' ')}`,
      })
      await run('git', ['checkout', '--merge', '--', f], { cwd: dir })
      await ask(new Map([[f, stages]]))
      await add([f])
    }
  }
}

// agents settling conflicts at once: each reads code, none builds anything
const ABREAST = 3
/**
 * Settle a stack's conflicts before its rebase starts, side by side: each in a worktree of its own, and remembered, so
 * the rebase goes past it. Conflicts in different files are met at once; of those in one file the lowest PR's first, as
 * the next one depends on how that went: the stack is looked through again after each round. One that isn't settled
 * here stops the rebase as ever, and is settled there.
 */
export async function solveAhead(
  dir: string,
  look: () => Promise<Clash[]>,
  log: Log,
  settle: (wt: string, c: Clash) => Promise<void>,
) {
  const tried = new Set<string>()
  const id = (c: Clash) => `${c.sha} ${c.files.join(' ')}` // once each, settled or not: the rebase is there for the rest
  for (let round = 0; ; round++) {
    const clashes = (await look()).filter((c) => c.sha && !tried.has(id(c)))
    const now = sideBySide(clashes)
      .map((row) => row[0])
      .slice(0, ABREAST)
    // one after the other is what the rebase does anyway
    if (!now.length || (!round && now.length < 2)) return
    log({
      kind: 'event',
      text: `Settling ${now.length} of ${clashes.length} conflict${clashes.length === 1 ? '' : 's'} at the same time: ${now.map((c) => `#${c.number} ${c.files.map((f) => basename(f)).join(', ')}`).join('; ')}`,
    })
    // made one after the other: git reads every worktree of the repository as it makes one, and fails on one half made
    const made = new Map<Clash, string | Error>()
    for (const [i, c] of now.entries()) {
      const wt = `${dir}-ahead-${i}`
      const add = run('git', ['worktree', 'add', '-q', '-f', '--detach', wt, c.onto], { cwd: dir })
      made.set(
        c,
        await add.then(
          () => wt,
          (e: Error) => e,
        ),
      )
    }
    let settled = 0
    await Promise.all(
      now.map(async (c) => {
        tried.add(id(c))
        const wt = made.get(c)!
        try {
          if (typeof wt !== 'string') throw wt
          // (it stops on the conflict, which is what it is for)
          await run('git', ['-c', 'core.hooksPath=/dev/null', 'cherry-pick', '-n', c.sha!], { cwd: wt }).catch(() => {})
          if ((await unmerged(wt)).size) await settle(wt, c)
          settled++
        } catch (e) {
          const why = (e as Error).message.split('\n')[0]
          log({ kind: 'event', text: `#${c.number}: not settled ahead (${why}); the rebase will stop on it` })
        }
      }),
    )
    for (const wt of made.values())
      if (typeof wt === 'string') await run('git', ['worktree', 'remove', '--force', wt], { cwd: dir }).catch(() => {})
    if (!settled) return // (stopped, or out of budget)
  }
}

/** Hand it to an agent, again while it is still open. */
async function byAgent(dir: string, feedId: string, log: Log) {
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
    const key = `${feedId}:${basename(dir)}:rebase` // several at once in one stack (solveAhead)
    children.set(key, child) // counts as a running job, so a restart waits for it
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
      children.delete(key)
      // the rebase stays open until Concierge continues it: resolved is no unmerged file left
      const stuck = await unmerged(dir).then(
        (l) => l.size > 0,
        () => true,
      )
      resolve(!stuck ? 'done' : signedOut ? 'signed-out' : 'stuck')
    })
  })
}
