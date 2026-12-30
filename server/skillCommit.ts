// Committing an approved skill change to a source we own. Concierge's clone of a source (setup.ts sourceClone) is
// shallow and reset every ten minutes, so edits never go there: each owned source gets a writable full clone of its
// own (STATE_DIR/skill-edits/<slug>), and every change is a commit on a branch of its own, opened as a pull request.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { capture } from './proc.ts'
import { assertCommand } from './publish.ts'
import { refuseCopied } from './skillCopied.ts'

// a command's outcome as data: capture throws on a non-zero exit, with what it said
type Out = { ok: boolean; stdout: string; stderr: string }
// a push or a gh write asks the publish switch first, as every outward command does (a dry run sends nothing)
export const tryRun = (cmd: string, args: string[], o: { cwd?: string; timeout?: number } = {}): Promise<Out> => {
  if (!args.includes('--dry-run')) assertCommand(cmd, args)
  return capture(cmd, args, o).then(
    (r) => ({ ok: true, ...r }),
    (e: { stdout?: string; stderr?: string; message?: string }) => ({
      ok: false,
      stdout: e.stdout ?? '',
      stderr: e.stderr || e.message || '',
    }),
  )
}
const git = async (dir: string, args: string[], timeout = 60_000) => {
  const r = await tryRun('git', ['-C', dir, ...args], { timeout })
  if (!r.ok) throw new Error(`git ${args[0]}: ${(r.stderr || r.stdout).trim().split('\n').pop()}`)
  return r.stdout.trim()
}

/**
 * Who a commit made here is by, when the machine names nobody (no git config, no GIT_AUTHOR_*: a fresh container): git
 * then refuses to commit, and Open PR failed with git's own words. Concierge itself, as its other commits are
 * (setup.ts, worktrees.ts); nothing when somebody is configured.
 */
async function asWhom(dir: string): Promise<string[]> {
  const known = await Promise.all(
    ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((k) => tryRun('git', ['-C', dir, 'var', k], { timeout: 5000 })),
  )
  return known.every((r) => r.ok) ? [] : ['-c', 'user.name=Concierge', '-c', 'user.email=concierge@localhost']
}

/** The writable clone of `url` in `root`: cloned once (full history), fetched on every use. */
export async function editClone(url: string, dir: string): Promise<string> {
  const had = await tryRun('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 })
  if (!had.ok || had.stdout.trim() !== url) {
    await rm(dir, { recursive: true, force: true })
    await mkdir(dirname(dir), { recursive: true })
    const r = await tryRun('git', ['clone', '-q', url, dir], { timeout: 180_000 })
    if (!r.ok) throw new Error(`clone ${url}: ${r.stderr.trim().split('\n').pop()}`)
  } else {
    await git(dir, ['fetch', '-q', '--prune', 'origin'], 120_000)
    await backToMain(dir)
  }
  return dir
}

/**
 * The writable clone goes back to its main after each write: a PR's branch left checked out made the skill's page read
 * the PR's text as the source's (a diverged copy with Concierge's other clone). Concierge's own clone: forced.
 */
export async function backToMain(dir: string) {
  const base = await defaultBranch(dir).catch(() => '')
  if (!base) return
  await tryRun('git', ['-C', dir, 'checkout', '-q', '-f', '-B', base, `origin/${base}`], { timeout: 30_000 })
  // what a write that stopped halfway left (a new skill's files): gone, so nothing reads them as the source's. Ignored
  // files too (-x): in a source whose .gitignore lists the skills it ships, a new skill's leftovers are ignored, and
  // stayed to make every later Open PR see that skill as changed upstream
  await tryRun('git', ['-C', dir, 'clean', '-ffdxq'], { timeout: 30_000 })
}

/**
 * A source whose .gitignore names the skills it ships (ignore everything, then `!/skills/<name>/` each): a new skill's
 * files are ignored there, so git would silently leave them out. Each ignored path in a skill folder its commit has
 * nothing of gets its folder named in that list, next to the others. What stays ignored inside (build noise) stays out. Returns
 * whether .gitignore changed.
 */
export async function allowNewSkills(dir: string, paths: string[]): Promise<boolean> {
  if (!paths.length) return false
  const hit = await tryRun('git', ['-C', dir, 'check-ignore', '--', ...paths], { timeout: 20_000 })
  const ignored = hit.stdout.split('\n').filter(Boolean)
  if (!ignored.length) return false
  const folders = new Set<string>()
  for (const p of ignored) {
    const parts = p.split('/')
    const folder =
      parts[0] === 'skills' && parts.length > 2 ? parts.slice(0, 2).join('/') : parts.length > 1 ? parts[0] : ''
    if (!folder) continue
    // (new: not in the commit it starts from; a file the draft moved there with git mv is staged, not committed)
    const tracked = await tryRun('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD', '--', folder], {
      timeout: 20_000,
    })
    if (!tracked.stdout.trim()) folders.add(folder)
  }
  if (!folders.size) return false
  const at = join(dir, '.gitignore')
  const text = await readFile(at, 'utf8').catch(() => undefined)
  if (text === undefined) return false
  const lines = text.split('\n')
  const add = [...folders].map((f) => `!/${f}/`).filter((l) => !lines.includes(l))
  if (!add.length) return false
  // next to the last folder the list names (`!/skills/<name>/`), else at the end
  let last = -1
  lines.forEach((l, i) => {
    if (/^!\/.+\/$/.test(l.trim())) last = i
  })
  if (last < 0) lines.push(...add)
  else lines.splice(last + 1, 0, ...add)
  await writeFile(at, lines.join('\n'))
  return true
}

/** The default branch the clone's origin has (main, master, …). */
export async function defaultBranch(dir: string): Promise<string> {
  const head = await git(dir, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')
  if (head) return head.replace(/^origin\//, '')
  await git(dir, ['remote', 'set-head', 'origin', '--auto']).catch(() => {})
  return (
    await git(dir, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD']).catch(() => 'origin/main')
  ).replace(/^origin\//, '')
}

/** Can we push to this clone's origin? A dry-run push of a new ref: the remote checks our right to write, nothing lands. */
export async function canPush(dir: string): Promise<boolean> {
  const r = await tryRun(
    'git',
    ['-C', dir, 'push', '--dry-run', '--porcelain', 'origin', `HEAD:refs/heads/concierge-probe-${Date.now()}`],
    { timeout: 30_000 },
  )
  return r.ok
}

export type Committed = { sha: string; branch: string; base: string; pr?: string; files: string[] }

type PrOpener = (args: string[], cwd: string) => Promise<Out>
const ghPr: PrOpener = (args, cwd) => tryRun('gh', args, { cwd, timeout: 60_000 })
let openPr = ghPr
/** Tests: how a pull request is opened (`gh pr create` and its arguments), in place of gh. */
export const usePrOpener = (f?: PrOpener) => {
  openPr = f ?? ghPr
}

/**
 * Write `files` (paths in the repo, their whole new text) on a new branch off the default branch, commit, push the
 * branch and open a pull request: what Concierge writes to a skill repository reaches its main only through a PR (a
 * branch alone was never merged). Each file's `edit` sees it as the default branch has it and may refuse (the skill
 * changed since the proposal was made). Nothing is ever pushed to the default branch itself.
 */
export async function commitFiles(p: Parameters<typeof commitOn>[0]): Promise<Committed> {
  try {
    return await commitOn(p)
  } finally {
    await backToMain(p.dir)
  }
}
async function commitOn(p: {
  dir: string
  files: { path: string; edit: (now: string) => string }[] // each file's new text, from its text on the default branch
  message: string
  branch: string
  title?: string
  body?: string
  ghRepo?: string // owner/name, for the PR
  remove?: { path: string; check?: (now: string) => void }[] // files the change deletes (a moved script's old place); each may refuse
}): Promise<Committed> {
  const base = await defaultBranch(p.dir)
  await git(p.dir, ['checkout', '-q', '-B', p.branch, `origin/${base}`])
  // every file is checked before any is written: a refusal (the skill changed since) leaves the clone as main has it
  const texts: string[] = []
  // each file as the default branch has it (git's copy, not the folder: nothing left in the folder counts)
  const onMain = async (path: string) => {
    const r = await tryRun('git', ['-C', p.dir, 'show', `origin/${base}:${path}`], { timeout: 20_000 })
    return r.ok ? r.stdout : ''
  }
  await refuseCopied({ files: p.files.map((f) => f.path), remove: (p.remove ?? []).map((r) => r.path) }, onMain)
  for (const f of p.files) texts.push(f.edit(await onMain(f.path)))
  for (const r of p.remove ?? []) r.check?.(await onMain(r.path))
  for (const [i, f] of p.files.entries()) {
    const at = join(p.dir, f.path)
    await mkdir(dirname(at), { recursive: true })
    await writeFile(at, texts[i])
  }
  for (const r of p.remove ?? []) await rm(join(p.dir, r.path), { force: true })
  const paths = [...p.files.map((f) => f.path), ...(p.remove ?? []).map((r) => r.path)]
  // a new skill in a source that lists the skills it ships: named in its .gitignore, in the same commit
  if (
    await allowNewSkills(
      p.dir,
      p.files.map((f) => f.path),
    )
  )
    paths.push('.gitignore')
  if (paths.length) await git(p.dir, ['add', '-A', '--', ...paths])
  if (!(await git(p.dir, ['status', '--porcelain'])).trim())
    throw new Error('Nothing to commit: the source already has it')
  await git(p.dir, [...(await asWhom(p.dir)), 'commit', '-q', '-m', p.message])
  const sha = await git(p.dir, ['rev-parse', 'HEAD'])
  await git(p.dir, ['push', '-q', '-u', 'origin', `${p.branch}:${p.branch}`], 120_000)
  const r = await openPr(
    [
      'pr',
      'create',
      ...(p.ghRepo ? ['-R', p.ghRepo] : []),
      '--base',
      base,
      '--head',
      p.branch,
      '--title',
      p.title ?? p.message.split('\n')[0],
      '--body',
      p.body ?? p.message,
    ],
    p.dir,
  )
  if (!r.ok) {
    // no PR came of it: the branch is taken down again, so a retry is not a second branch
    await tryRun('git', ['-C', p.dir, 'push', '-q', 'origin', '--delete', p.branch], { timeout: 60_000 })
    throw new Error(`gh pr create: ${r.stderr.trim().split('\n').pop()}; the pushed branch was removed again`)
  }
  return { sha, branch: p.branch, base, pr: r.stdout.trim().split('\n').pop(), files: paths }
}

/**
 * Undo a change that landed: a revert commit on a branch of its own off the default branch, opened as a pull request
 * (the change is on main, so only a PR takes it off). Its PR's link, else the revert's sha.
 */
export async function revertCommit(dir: string, c: { sha: string; branch: string; repo?: string }): Promise<string> {
  try {
    return await revertOn(dir, c)
  } finally {
    await backToMain(dir)
  }
}
async function revertOn(dir: string, c: { sha: string; branch: string; repo?: string }): Promise<string> {
  const base = await defaultBranch(dir)
  const branch = `${c.branch}-revert`
  await git(dir, ['fetch', '-q', '--prune', 'origin'], 120_000)
  await git(dir, ['cat-file', '-e', c.sha]).catch(() => git(dir, ['fetch', '-q', 'origin', c.sha])) // (its branch may be gone)
  await git(dir, ['checkout', '-q', '-B', branch, `origin/${base}`])
  await git(dir, [...(await asWhom(dir)), 'revert', '--no-edit', c.sha])
  await git(dir, ['push', '-q', '-u', 'origin', `${branch}:${branch}`], 120_000)
  const msg = (await git(dir, ['log', '-1', '--format=%s'])).trim()
  const r = await openPr(
    [
      'pr',
      'create',
      ...(c.repo ? ['-R', c.repo] : []),
      '--base',
      base,
      '--head',
      branch,
      '--title',
      msg,
      '--body',
      `Reverts ${c.sha.slice(0, 7)}.`,
    ],
    dir,
  )
  if (!r.ok) {
    await tryRun('git', ['-C', dir, 'push', '-q', 'origin', '--delete', branch], { timeout: 60_000 })
    throw new Error(`gh pr create: ${r.stderr.trim().split('\n').pop()}; the pushed branch was removed again`)
  }
  return r.stdout.trim().split('\n').pop() || (await git(dir, ['rev-parse', 'HEAD']))
}
