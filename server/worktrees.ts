// Worktrees across the watched repos: what each one is, whether it can go, and one call to remove those that can.
// Never loses work: anything with uncommitted changes, commits not on a remote (whose changes haven't landed another way), recent activity, a running crit or an
// open PR's review stays. Only the folder goes; branches are kept, and a detached HEAD is kept under refs/concierge/kept/.
import { execFile } from 'node:child_process'
import { access, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { CRIT_DIR } from './crit.ts'
import { fill, formerRepos, WT_DIR } from './config.ts'
import { config, state, type Pr } from './store.ts'
import { STATE_DIR } from './paths.ts'

const run = promisify(execFile)
const git = (cwd: string, ...args: string[]) =>
  run('git', ['-C', cwd, ...args], { timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).then(
    (r) => r.stdout,
  )

// mb: undefined while it is being sized; main: the clone it belongs to (Concierge's own, or the one used before it)
export type Worktree = {
  repo: string
  main?: string
  path: string
  branch?: string
  mb?: number
  remove: boolean
  why: string
  keep?: boolean
  forceable?: boolean
}

// where Concierge makes its worktrees, and where it made them before its own clones
const OWN = [...new Set([WT_DIR, join(STATE_DIR, 'worktrees')])]
const RECENT = 15 * 60_000
// idle this long, work and all: an agent's leftover (a Fix CI's own `git worktree add`), its work kept in a ref, the folder gone
const STALE = 2 * 3600_000

/** Folders crit is serving right now. */
async function liveCritDirs(): Promise<Set<string>> {
  const dir = join(CRIT_DIR, 'sessions')
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
  const sessions = await Promise.all(
    files.map((f) =>
      readFile(join(dir, f), 'utf8').then(
        (t) => JSON.parse(t),
        () => undefined,
      ),
    ),
  )
  return new Set(sessions.filter((s) => s?.pid && s.cwd && alive(s.pid)).map((s) => s.cwd as string))
}
const there = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  )

/**
 * Whether everything its commits change is already on GitHub in other commits: squash-merged into the default branch, or
 * rebased onto its own remote branch. Its old commits then count as "not on GitHub" forever, and the worktree (with its
 * branch, which `git branch -D` then refuses to delete) stayed. Merging HEAD into that ref changes nothing when it landed;
 * a conflict or any difference keeps it.
 */
export async function landed(path: string): Promise<boolean> {
  for (const ref of ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', '@{upstream}']) {
    const same = await Promise.all([
      git(path, 'merge-tree', '--write-tree', ref, 'HEAD'),
      git(path, 'rev-parse', `${ref}^{tree}`),
    ]).then(
      ([m, t]) => m.split('\n')[0].trim() === t.trim(),
      () => false,
    )
    if (same) return true
  }
  return false
}

/** The rule list, in order; the first that applies decides. Pure, so it is tested on its own. */
export function verdict(w: {
  path: string
  gone: boolean
  dirty: number
  unpushed: number
  touchedAgo: number
  crit: boolean
  openReviewOf?: number
  own?: { base: boolean; prOpen: boolean; pool?: boolean }
}): { remove: boolean; why: string; keep?: boolean; forceable?: boolean } {
  if (w.gone) return { remove: true, why: 'its folder is already gone' }
  if (w.own?.pool)
    return { remove: false, why: 'a reusable worktree (concierge-wt): checked out again for the next run' }
  if (w.own?.base) return { remove: false, why: 'the codebase map' }
  // work nobody touched for a day: kept under refs/concierge/kept/ (uncommitted changes committed first), the folder goes.
  // Agents' own worktrees piled up by the dozen this way, each with a commit or a change left in it
  if ((w.dirty || w.unpushed) && w.touchedAgo > STALE && !w.crit && !w.openReviewOf)
    return {
      remove: true,
      keep: true,
      why: `idle for two hours: its ${w.dirty ? 'changes' : 'commits'} are kept under refs/concierge/kept/`,
    }
  // Remove by force takes these too (their work kept in a ref first), only not while in use
  const forceable = w.touchedAgo >= RECENT && !w.crit && !w.openReviewOf
  if (w.dirty) return { remove: false, why: `${w.dirty} uncommitted change${w.dirty === 1 ? '' : 's'}`, forceable }
  if (w.unpushed)
    return { remove: false, why: `${w.unpushed} commit${w.unpushed === 1 ? '' : 's'} not on GitHub`, forceable }
  if (w.touchedAgo < RECENT) return { remove: false, why: 'in use in the last 15 minutes' }
  if (w.crit) return { remove: false, why: 'crit is running in it' }
  if (w.openReviewOf) return { remove: false, why: `the crit review of open PR #${w.openReviewOf}` }
  if (w.own?.prOpen) return { remove: false, why: 'Explain for an open PR', forceable: true }
  return { remove: true, why: 'clean, pushed and idle' }
}

/** The closed PR a worktree was for: its branch is the PR's head, or its folder is named for the PR (revise/5542,
 * revise/wt-5596, review-pr-5521, owner-repo-5614). */
export function closedPrOf(repo: string, path: string, branch?: string): number | undefined {
  const n = Number(/(?:revise\/(?:wt-)?|review-pr-|worktrees\/[^/]+-)(\d+)(?:[/-]|$)/.exec(path)?.[1])
  const pr = Object.values(state.prs).find((p) => p.repo === repo && ((branch && p.head === branch) || p.number === n))
  return pr?.closed ? pr.number : undefined
}

let cache: { at: number; list: Worktree[] } | undefined
const asked = new Map<string, { sig: string; at: number; dirty: number; unpushed: number }>()

// sizes: du takes seconds per big worktree through a container's file sharing, and they barely change, so each is
// measured in the background, one at a time, and remembered for 30 minutes; the list never waits for it
const sizes = new Map<string, { mb: number; at: number }>()
const sizing: string[] = []
let sizer: Promise<void> | undefined
function sizeLater(path: string) {
  const s = sizes.get(path)
  if ((s && Date.now() - s.at < 30 * 60_000) || sizing.includes(path)) return
  sizing.push(path)
  sizer ??= (async () => {
    while (sizing.length) {
      const p = sizing[0]
      // installed packages and caches left out: walking them is what made du slow (and filled Docker's file cache)
      const kb = await run(
        'du',
        [
          '-sk',
          '--exclude=node_modules',
          '--exclude=.venv',
          '--exclude=.pnpm-store',
          '--exclude=.nx',
          '--exclude=.turbo',
          p,
        ],
        { timeout: 120_000 },
      ).then(
        (r) => Number(r.stdout.split('\t')[0]) || 0,
        () => 0,
      )
      sizes.set(p, { mb: Math.round(kb / 1024), at: Date.now() })
      sizing.shift()
    }
    sizer = undefined
    if (cache) for (const w of cache.list) w.mb = sizes.get(w.path)?.mb ?? w.mb
  })()
}

export async function worktrees(fresh = false): Promise<Worktree[]> {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.list
  if (fresh) asked.clear() // before removing anything, git is asked again about every one
  const crit = await liveCritDirs()
  // where open PRs' crit reviews live (so Restart crit keeps working), and which PRs Concierge still tracks open
  const openPrs = Object.values(state.prs).filter((p) => !p.closed)
  const reviewDir = new Map(openPrs.filter((p) => p.job?.critCwd).map((p) => [p.job!.critCwd!, p.number]))
  // and where your review skill puts each open PR's worktree (config.agent.worktree), crit seen there or not
  if (config.agent.worktree)
    for (const p of openPrs)
      if (config.repos[p.repo])
        reviewDir.set(
          fill(config.agent.worktree, { repoPath: config.repos[p.repo], number: p.number, repo: p.repo }),
          p.number,
        )
  const openIds = new Set(openPrs.map((p) => p.id.replace(/[/#]/g, '-')))
  const out: Worktree[] = []
  // the clones repos used before Concierge's own too: the worktrees made there are still to be seen and cleaned
  for (const [repo, main] of [...Object.entries(config.repos), ...Object.entries(formerRepos())]) {
    if (!(await there(main))) continue
    const porcelain = await git(main, 'worktree', 'list', '--porcelain').catch(() => '')
    const entries = porcelain
      .split('\n\n')
      .map((b) => ({
        path: b.match(/^worktree (.+)$/m)?.[1] ?? '',
        branch: b.match(/^branch refs\/heads\/(.+)$/m)?.[1],
        gone: /^prunable/m.test(b),
      }))
      .filter((e) => e.path && e.path !== main)
    await Promise.all(
      entries.map(async (e) => {
        const gone = e.gone || !(await there(e.path))
        // its git folder, from the ".git" file a worktree has (no git process: starting one blocks the server a moment,
        // and this ran three per worktree every minute; profiled, it was most of the server's busy time)
        const gd = gone
          ? ''
          : await readFile(join(e.path, '.git'), 'utf8').then(
              (t) => {
                const g = /^gitdir: (.+)$/m.exec(t)?.[1]?.trim() ?? ''
                return g && (g.startsWith('/') ? g : join(e.path, g))
              },
              () => join(e.path, '.git'),
            )
        // "last used": its HEAD and HEAD log move on every checkout and commit (not its index: git status rewrites that)
        const marks = gd
          ? (
              await Promise.all(
                [join(gd, 'HEAD'), join(gd, 'logs', 'HEAD')].map((f) =>
                  stat(f).then(
                    (x) => x.mtimeMs,
                    () => undefined,
                  ),
                ),
              )
            ).filter((m): m is number => m != null)
          : []
        // what git says (changes, unpushed commits) is asked again only when its HEAD, log or index moved, or 10 minutes on
        const sig = gd
          ? [
              ...marks,
              await stat(join(gd, 'index')).then(
                (x) => x.mtimeMs,
                () => 0,
              ),
            ].join(',')
          : ''
        const had = asked.get(e.path)
        const [dirty, unpushed] = gone
          ? [0, 0]
          : had && had.sig === sig && Date.now() - had.at < 10 * 60_000
            ? [had.dirty, had.unpushed]
            : await Promise.all([
                git(e.path, 'status', '--porcelain').then(
                  (s) => s.split('\n').filter(Boolean).length,
                  () => 0,
                ),
                git(e.path, 'rev-list', '--count', 'HEAD', '--not', '--remotes').then(
                  async (s) => (Number(s.trim()) && !(await landed(e.path)) ? Number(s.trim()) : 0),
                  () => 0,
                ),
              ]).then(([d, u]) => {
                asked.set(e.path, { sig, at: Date.now(), dirty: d, unpushed: u })
                return [d, u]
              })
        // a closed PR's worktree: its commits are on GitHub in the PR (merged into a stacked base, or since buried under
        // main's own changes, which the landed check can't see), so they don't keep it
        const closed = unpushed ? closedPrOf(repo, e.path, e.branch) : undefined
        const touchedAgo = marks.length ? Date.now() - Math.max(...marks) : Infinity
        const own = OWN.find((d) => e.path.startsWith(d + '/'))
        const name = own ? e.path.slice(own.length + 1) : undefined
        const v = verdict({
          path: e.path,
          gone,
          dirty,
          unpushed: closed ? 0 : unpushed,
          touchedAgo,
          crit: crit.has(e.path),
          openReviewOf: reviewDir.get(e.path),
          own: name
            ? { base: name.endsWith('-base'), prOpen: openIds.has(name), pool: name.startsWith('pool/') }
            : undefined,
        })
        if (!gone) sizeLater(e.path)
        out.push({ repo, main, path: e.path, branch: e.branch, mb: gone ? 0 : sizes.get(e.path)?.mb, ...v })
      }),
    )
  }
  out.sort((a, b) => Number(b.remove) - Number(a.remove) || (b.mb ?? 0) - (a.mb ?? 0))
  cache = { at: Date.now(), list: out }
  return out
}

/** A PR's own worktrees: its Explain copy, its crit review folder, and any worktree on its branch. */
export function belongsTo(
  w: Pick<Worktree, 'path' | 'branch' | 'repo'>,
  pr: Pick<Pr, 'id' | 'repo' | 'number' | 'head'>,
) {
  if (w.repo !== pr.repo) return false
  if (OWN.some((d) => w.path === join(d, pr.id.replace(/[/#]/g, '-')))) return true
  if (
    config.agent.worktree &&
    w.path === fill(config.agent.worktree, { repoPath: config.repos[pr.repo], number: pr.number, repo: pr.repo })
  )
    return true
  return !!w.branch && w.branch === pr.head
}

/** Remove every worktree the rules allow (only those `only` accepts, when given), then prune. Re-checks each first. */
export async function cleanWorktrees(
  only?: (w: Worktree) => boolean,
  force = false,
): Promise<{ removed: number; mb: number; failed: string[] }> {
  // by force: also those with work in them (kept in a ref first) and an open PR's Explain copy, never one in use
  const list = (await worktrees(true))
    .filter((w) => (w.remove || (force && w.forceable)) && (!only || only(w)))
    .map((w) => (w.remove ? w : { ...w, keep: true }))
  let removed = 0,
    mb = 0
  const failed: string[] = []
  for (const w of list) {
    const main = w.main ?? config.repos[w.repo]
    try {
      // no branch holds its commits: kept under refs/concierge/kept/ first, so removing the folder never orphans them
      const name = `refs/concierge/kept/${w.path.split('/').slice(-2).join('-')}`
      // its uncommitted changes as a commit first, so the ref below holds them too
      if (w.keep && (await there(w.path)))
        await git(w.path, 'add', '-A')
          .then(() =>
            git(
              w.path,
              '-c',
              'user.name=Concierge',
              '-c',
              'user.email=concierge@localhost',
              'commit',
              '-qm',
              `kept by Concierge: left uncommitted in ${w.path}`,
              '--no-verify',
            ),
          )
          .catch(() => {})
      if ((await there(w.path)) && (!w.branch || w.keep)) {
        const head = (await git(w.path, 'rev-parse', 'HEAD')).trim()
        await git(main, 'update-ref', name, head)
      }
      if (await there(w.path)) await git(main, 'worktree', 'remove', ...(w.keep ? ['--force'] : []), w.path)
      removed++
      mb += w.mb ?? 0
      sizes.delete(w.path)
    } catch (e) {
      failed.push(`${w.path}: ${(e as Error).message.split('\n')[0]}`)
    }
  }
  for (const main of new Set(list.map((w) => w.main ?? config.repos[w.repo])))
    await git(main, 'worktree', 'prune').catch(() => {})
  cache = undefined
  return { removed, mb, failed }
}
