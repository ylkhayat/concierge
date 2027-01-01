// A stack's branches put back on one another by `gh stack rebase`, in a clone of Concierge's own, and pushed under leases.
import { existsSync, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { exec, type Result } from '../ghstack.ts'

const must = async (cmd: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv) => {
  const r = await exec(cmd, args, cwd, env)
  if (r.code !== 0)
    throw new Error(`${cmd} ${args[0]} failed: ${(r.err || r.out).trim().split('\n').slice(-3).join(' ')}`)
  return r.out.trim()
}

/** A clone of Concierge's own for the rebases of one repository: shares the objects of your checkout, never your branches or
 *  worktrees (gh stack wants every branch of the stack checked out by turns, and a branch is in one worktree at a time). */
export async function scratchClone(main: string, dir: string): Promise<string> {
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dir, { recursive: true })
    await must('git', ['clone', '-q', '--shared', '--no-checkout', main, dir])
    await must('git', ['remote', 'set-url', 'origin', await must('git', ['remote', 'get-url', 'origin'], main)], dir)
  }
  // a run cut short left a rebase, a conflict worktree and gh stack's record: all of it goes, nothing here is anyone's work
  await exec('gh', ['stack', 'rebase', '--abort'], dir)
  await exec('git', ['rebase', '--abort'], dir)
  for (const l of (await exec('git', ['worktree', 'list', '--porcelain'], dir)).out.split('\n').slice(1))
    if (l.startsWith('worktree ')) await exec('git', ['worktree', 'remove', '--force', l.slice(9)], dir)
  await exec('git', ['worktree', 'prune'], dir)
  const gitdir = await must('git', ['rev-parse', '--absolute-git-dir'], dir)
  await rm(join(gitdir, 'gh-stack'), { force: true })
  await must('git', ['checkout', '-q', '-f', '--detach', 'HEAD'], dir).catch(() => {})
  for (const b of (await must('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], dir))
    .split('\n')
    .filter(Boolean))
    await exec('git', ['branch', '-D', b], dir)
  return dir
}

/** What `gh stack rebase` said when it stopped on a conflict (exit 3). */
export type Conflict = { worktree: string; files: string[] }
export const conflictOf = (out: string): Conflict => {
  const text = out.replace(/\r/g, '\n'),
    at = text.indexOf('Conflicted files:'),
    files: string[] = []
  if (at >= 0)
    for (const l of text
      .slice(at + 'Conflicted files:'.length)
      .split('\n')
      .slice(1)) {
      // real output: "  C f2.txt (lines 1–5)": a status letter, the path, the conflicted lines
      const f = l
        .replace(/^\s*[-*•]?\s*(?:[A-Z]\s+(?=\S))?/, '')
        .replace(/\s+\(lines? [^)]*\)\s*$/, '')
        .trim()
      if (!f || /^[A-Z][\w ]*:/.test(f)) {
        if (files.length || f) break
        continue
      }
      files.push(f)
    }
  return { worktree: /Conflict worktree:\s*(.+)/.exec(text)?.[1]?.trim() ?? '', files }
}

export type Rebased = { old: string[]; fresh: string[]; dir: string }
/**
 * These PRs (bottom to top, each on the one below, the bottom on `base`) rebased by `gh stack rebase`, in `dir` (a scratchClone):
 * the branches are made from what GitHub has, `gh stack init` adopts them as one stack (it looks the PRs up, but needs no stack on GitHub, so a PR on its own, or a chain GitHub doesn't list yet, rebases the same way), then the cascade.
 * A conflict (exit 3) goes to `onConflict` with the files and the worktree git stopped in; when that returns the rebase is
 * continued, and again for the next conflict. Nothing is pushed here; any failure aborts, leaving every branch as it was.
 * `trunk`: also onto the latest trunk (Smart rebase); off, only each branch onto the one below it (Publish never moves the base).
 */
export async function rebaseStack(
  dir: string,
  chain: { number: number; head: string; base: string }[],
  onConflict: (c: Conflict) => Promise<void>,
  o: { trunk?: boolean; log?: (s: string) => void } = {},
): Promise<Rebased> {
  const log = o.log ?? (() => {})
  const gh = async (args: string[], env?: NodeJS.ProcessEnv) => {
    log(`gh ${args.join(' ')}`)
    for (let i = 0; ; i++) {
      const r = await exec('gh', args, dir, env)
      if (r.code === 8 && i < 10) {
        await new Promise((d) => setTimeout(d, 1000)) // another gh stack holds its record: a moment
        continue
      }
      return { ...r, text: `${r.out}\n${r.err}` }
    }
  }
  await must('git', ['fetch', '-q', 'origin', chain[0].base, ...chain.map((p) => p.head)], dir)
  const old = await Promise.all(chain.map((p) => must('git', ['rev-parse', `refs/remotes/origin/${p.head}`], dir)))
  for (const [i, p] of chain.entries()) await must('git', ['branch', '-f', p.head, old[i]], dir)
  // gh stack finds its stack from the branch it is on and refuses a detached HEAD ("not on any branch")
  await must('git', ['checkout', '-q', '-f', chain[0].head], dir)
  const set = await gh(['stack', 'init', '--base', chain[0].base, ...chain.map((p) => p.head)])
  if (set.code !== 0) throw new Error(`gh stack couldn't set the stack up here: ${explain(set)}`)
  const abort = async () => void (await gh(['stack', 'rebase', '--abort']))
  try {
    let r = await gh(['stack', 'rebase', ...(o.trunk === false ? ['--no-trunk'] : [])])
    for (let goes = 0; r.code === 3; goes++) {
      const c = conflictOf(r.text)
      if (!c.worktree || goes >= chain.length * 3)
        throw new Error('the rebase stopped on conflicts that are not resolving')
      await onConflict(c)
      r = await gh(['stack', 'rebase', '--continue'], { GIT_EDITOR: 'true' })
    }
    if (r.code !== 0) throw new Error(`gh stack rebase failed: ${explain(r)}`)
  } catch (e) {
    await abort()
    throw e
  }
  const fresh = await Promise.all(chain.map((p) => must('git', ['rev-parse', `refs/heads/${p.head}`], dir)))
  return { old, fresh, dir }
}
const explain = (r: Result) =>
  (r.err || r.out)
    .split('\n')
    .filter((l) => l.trim() && !/gh event listen/.test(l))
    .slice(-3)
    .join(' ')
    .slice(0, 300)

/**
 * Push what a rebase made, each branch under its own lease: `expected[i]` is the sha Concierge last saw on GitHub for it. One
 * atomic push, so a lease that fails (someone else pushed that branch since) stops all of it, and says which PR.
 */
export async function pushLeased(
  dir: string,
  chain: { number: number; head: string }[],
  expected: string[],
  fresh: string[],
): Promise<number[]> {
  const moved = chain.flatMap((p, i) => (fresh[i] !== expected[i] ? [{ p, from: expected[i], to: fresh[i] }] : []))
  if (!moved.length) return []
  const r = await exec(
    'git',
    [
      'push',
      '-q',
      '--atomic',
      'origin',
      ...moved.map((m) => `--force-with-lease=refs/heads/${m.p.head}:${m.from}`),
      ...moved.map((m) => `${m.to}:refs/heads/${m.p.head}`),
    ],
    dir,
  )
  if (r.code !== 0) {
    const text = r.err || r.out
    const stale = /stale info|\[rejected\]|fetch first|non-fast-forward/i.test(text)
    // an atomic push names every branch it held back; the one whose lease failed says why
    const line = text.split('\n').find((l) => /stale info|non-fast-forward|fetch first/i.test(l)) ?? ''
    const which = moved.find((m) => new RegExp(`\\b${m.p.head}\\b`).test(line))
    throw new Error(
      stale
        ? `${which ? `#${which.p.number}` : 'a branch'} changed on GitHub since Concierge last saw it (someone pushed it), so nothing was pushed: look at what changed, then run it again`
        : `git push failed: ${text.trim().split('\n').slice(-2).join(' ')}`,
    )
  }
  return moved.map((m) => m.p.number)
}
