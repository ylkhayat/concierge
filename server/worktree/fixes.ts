// The fix ledger: what Publish lands. A fix is a record Concierge owns (state.fixes, replicated with the rest of the
// state), holding the change as patch text, made once from what an agent committed. Agents still leave their commits
// marked with `git update-ref refs/concierge/fix/<head>`, but that ref is only a drop box: when a run ends, on the
// machine it ran on, every mark in that clone is read (`drain`), kept in the ledger, and only then deleted (`taken`).
// Publish never reads refs; it applies the ledger's pending fixes (land.ts `applyInMemory`). So which machine a run used, an old worktree
// marking again, or a restack since, can't make a fix vanish or land twice: a fix whose change is already in the PR is
// spent, decided by content, never by author, date or subject (CLAUDE.md "A fix is a record").
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { FIX_REF, headOf, SUBMITTED } from '../side.ts'
import { groupBy, perPass } from '../onePass.ts'
import { patchOf } from '../store.ts'

export type Fix = {
  id: string
  pr: string
  head: string // the PR (owner/repo#n) and its branch
  base: string // the PR head the fix was made on
  commits: string[]
  subjects: string[] // the agent's commits it holds (their shas there), oldest first
  // `git format-patch` of those commits: lands on any machine. Here only until the fix is saved: then it is an entry of
  // its own (patches.ts), read with store.ts patchOf
  patch?: string
  run?: string
  machine?: string
  at: string
  state: 'pending' | 'landed' | 'spent' | 'superseded' | 'failed'
  landedAs?: string
  why?: string
  endedAt?: string
}
export type Harvest =
  { base: string; commits: string[]; subjects: string[]; patch: string } | { spent: true } | { missing: string }
type Git = (args: string[], cwd?: string) => Promise<string>

const run = promisify(execFile)
const gitIn =
  (cwd: string): Git =>
  (args, at = cwd) =>
    run('git', args, { cwd: at, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }).then((r) => r.stdout.trim())
// a patch as git wrote it, never trimmed: trimming cut a last context line that is blank (one space), so the hunk came
// up short and every Publish failed it as "corrupt patch", sent it back to the agent, and the redo was cut the same way
const formatPatch = (dir: string, commits: string[]) =>
  Promise.all(
    commits.map((c) =>
      run('git', ['format-patch', '-1', '--stdout', '--no-signature', c], {
        cwd: dir,
        timeout: 120_000,
        maxBuffer: 64 * 1024 * 1024,
      }).then((r) => r.stdout),
    ),
  ).then((ps) => ps.join(''))

/** A patch with a hunk shorter than its header says: cut by the old trim. */
export function shortHunks(patch: string): boolean {
  const L = patch.split('\n')
  for (let i = 0; i < L.length; i++) {
    const m = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(L[i])
    if (!m) continue
    let a = Number(m[1] ?? 1),
      b = Number(m[2] ?? 1),
      j = i + 1
    for (; (a > 0 || b > 0) && j < L.length; j++) {
      const c = L[j][0]
      if (c === ' ') {
        a--
        b--
      } else if (c === '-') a--
      else if (c === '+') b--
      else if (c !== '\\') break
    }
    if (a > 0 || b > 0) return true
  }
  return false
}

/** Rebuild a fix's patch, cut or gone, from its commits where this clone has them; a failed one goes back to pending. True if repaired. */
export async function repair(dir: string, f: Fix): Promise<boolean> {
  const had = patchOf(f)
  if (
    (had !== undefined && !shortHunks(had)) ||
    !f.commits.length ||
    !(
      await Promise.all(
        f.commits.map((c) =>
          gitIn(dir)(['cat-file', '-e', `${c}^{commit}`]).then(
            () => true,
            () => false,
          ),
        ),
      )
    ).every(Boolean)
  )
    return false
  const patch = (f.patch = await formatPatch(dir, f.commits))
  if (f.state === 'failed') Object.assign(f, { state: 'pending', why: undefined, endedAt: undefined })
  return !shortHunks(patch)
}
// a commit whose change is already in `onto`: merging it there changes nothing (the old three-argument merge-tree prints
// what the merge would change, nothing when nothing)
const applied = (git: Git, c: string, onto: string) =>
  git(['merge-tree', `${c}^`, onto, c]).then(
    (o) => !o.trim(),
    () => false,
  )

/** The fix in `sha` for branch `head`, on the machine that has it: its commits beyond the PR, minus those already in it. */
export async function harvest(dir: string, head: string, sha: string): Promise<Harvest> {
  const git = gitIn(dir)
  if (
    !(await git(['cat-file', '-e', `${sha}^{commit}`]).then(
      () => true,
      () => false,
    ))
  )
    return { missing: `${sha.slice(0, 9)} isn't in this clone` }
  await git(['fetch', '-q', 'origin', head]).catch(() => {})
  const tip = await git(['rev-parse', '-q', '--verify', `refs/remotes/origin/${head}`]).catch(() => '')
  if (!tip) return { missing: `origin/${head} isn't known here` }
  // where the agent started: the PR head it took. The clone's reflog of origin/<head> holds every head it fetched, so
  // --fork-point finds it even after a restack moved the PR. A plain merge-base reached back past the old copies of the
  // PR's own commits (and those below), and took them as the fix: 35 patches for a one-commit fix, each skipped by the
  // conflict agent, ten minutes a Publish. Not known (the reflog doesn't have it): the fix sits on the PR as it is, or
  // it's said, never guessed
  const from =
    (await git(['merge-base', '--fork-point', `refs/remotes/origin/${head}`, sha]).catch(() => '')) ||
    (await git(['merge-base', '--is-ancestor', tip, sha]).then(
      () => tip,
      () => '',
    ))
  if (!from)
    return {
      missing: `can't tell which commits of ${sha.slice(0, 9)} are the fix: it isn't built on any head of ${head} this clone has seen`,
    }
  const commits: string[] = []
  for (const c of (await git(['rev-list', '--reverse', '--no-merges', sha, `^${from}`])).split('\n').filter(Boolean))
    if (!(await applied(git, c, tip))) commits.push(c)
  if (!commits.length) return { spent: true }
  const patch = await formatPatch(dir, commits)
  const subjects = await Promise.all(commits.map((c) => git(['log', '-1', '--format=%s', c])))
  return { base: tip, commits, subjects, patch }
}

// the HEAD of every worktree, but one in the middle of a rebase: what it has there is a part of its work
async function standing(git: Git): Promise<string[]> {
  const out: string[] = []
  for (const w of (await git(['worktree', 'list', '--porcelain']).catch(() => '')).split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(w)?.[1],
      head = /^HEAD (\w+)$/m.exec(w)?.[1]
    if (!path || !head) continue
    const at = await git(['rev-parse', '--path-format=absolute', '--git-path', 'rebase-merge'], path).catch(() => '')
    if (!at || !existsSync(at)) out.push(head)
  }
  return out
}

/**
 * Commits made for `head` that nobody marked: a local branch or a worktree's HEAD that sits on the PR as it is on
 * GitHub, ahead of it. An agent that committed and forgot the mark left a fix Publish could not see ("nothing to land",
 * with seven commits waiting in its worktree), and each go only confirmed that the push had not landed. The furthest
 * ahead is the fix. ponytail: any such commits count, whoever made them; Publish is still pressed by you, and what was
 * taken is said on the PR.
 */
export async function unmarked(dir: string, head: string): Promise<string | undefined> {
  const git = gitIn(dir)
  await git(['fetch', '-q', 'origin', head]).catch(() => {})
  const tip = await git(['rev-parse', '-q', '--verify', `refs/remotes/origin/${head}`]).catch(() => '')
  if (!tip) return
  const tips = new Set(
    [
      ...(await git(['for-each-ref', '--format=%(objectname)', 'refs/heads']).catch(() => '')).split('\n'),
      ...(await standing(git)),
    ].filter((x) => x && x !== tip),
  )
  let best: string | undefined,
    most = 0
  for (const sha of tips) {
    if (
      !(await git(['merge-base', '--is-ancestor', tip, sha]).then(
        () => true,
        () => false,
      ))
    )
      continue
    const n = Number(await git(['rev-list', '--count', `${tip}..${sha}`]).catch(() => '0'))
    if (n > most) {
      most = n
      best = sha
    }
  }
  return best
}

/**
 * This clone's marks (only those committed since `since`, when given), each with the fix it stands for. Nothing is
 * deleted here: a mark stays until the ledger holds its fix (`taken`). It was deleted as it was read, so an answer that
 * never arrived, or a restart before the save, left a fix that nothing pointed to any more.
 */
export async function drain(
  dir: string,
  since?: string,
  heads: string[] = [],
): Promise<{ head: string; sha: string; got: Harvest }[]> {
  const git = gitIn(dir)
  const refs = (
    await git([
      'for-each-ref',
      '--format=%(refname) %(objectname) %(committerdate:iso-strict)',
      FIX_REF,
      SUBMITTED,
    ]).catch(() => '')
  )
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split(' '))
  const out: { head: string; sha: string; got: Harvest }[] = []
  for (const [ref, sha, when] of refs) {
    // ponytail: "since" by commit time, so another machine's leftovers from long ago aren't taken; a run still going
    // that marks later is collected again when it ends (the newer fix supersedes this one)
    if (since && Date.parse(when) < Date.parse(since) - 60_000) continue
    out.push({ head: headOf(ref), sha, got: await harvest(dir, headOf(ref), sha) })
  }
  // a PR this run was for, with nothing marked for it: what was committed on top of it and left unmarked
  for (const head of heads) {
    if (out.some((x) => x.head === head)) continue
    const sha = await unmarked(dir, head).catch(() => undefined)
    if (sha) out.push({ head, sha, got: await harvest(dir, head, sha) })
  }
  return out
}

/**
 * Take marks out of the drop box, once the ledger holds what they stood for. Each goes only while it still names the
 * commit that was read: one the agent has moved since stays, and is read next time. Taking one twice does nothing.
 */
export async function taken(dir: string, marks: { head: string; sha: string }[]) {
  const git = gitIn(dir)
  const refs = (
    await git(['for-each-ref', '--format=%(refname) %(objectname)', FIX_REF, SUBMITTED]).catch(() => '')
  ).split('\n')
  for (const l of refs) {
    const [ref, sha] = l.split(' ')
    if (marks.some((m) => m.sha === sha && m.head === headOf(ref)))
      await git(['update-ref', '-d', ref, sha]).catch(() => {})
  }
}

/** Put a harvest in the ledger. One that holds an older pending fix's commits supersedes it; one already held is kept once. */
export function record(
  ledger: Record<string, Fix>,
  pr: string,
  head: string,
  h: Harvest,
  meta: { run?: string; machine?: string } = {},
): Fix | 'same' | 'spent' | 'missing' {
  if ('spent' in h) return 'spent'
  if ('missing' in h) return 'missing'
  // the same commits again, whatever became of them (landed, spent, left out): held once. A mark taken again (a restart
  // collecting a clone's leftovers, an old worktree marking again) made a new pending fix of one Publish had already
  // left out, and every Publish tried it and woke its agent again. Only a new commit makes a new fix
  if (
    Object.values(ledger).some(
      (f) => f.pr === pr && f.state !== 'superseded' && h.commits.every((c) => f.commits.includes(c)),
    )
  )
    return 'same'
  const mine = Object.values(ledger).filter((f) => f.pr === pr && f.state === 'pending')
  const at = new Date().toISOString()
  for (const f of mine)
    if (f.commits.every((c) => h.commits.includes(c))) Object.assign(f, { state: 'superseded', endedAt: at })
  const fix: Fix = { id: randomUUID().slice(0, 12), pr, head, ...h, ...meta, at, state: 'pending' }
  ledger[fix.id] = fix
  return fix
}

export const pendingFor = (ledger: Record<string, Fix> | undefined, pr: string): Fix[] =>
  perPass('pendingFor', ledger, () =>
    groupBy(
      Object.values(ledger ?? {})
        .filter((f) => f.state === 'pending')
        .sort((a, b) => a.at.localeCompare(b.at)),
      (f) => f.pr,
    ),
  ).get(pr) ?? []

/**
 * The commit a PR's marked fix ends at, for whoever needs the commit itself (the force-push of a rebased branch): the
 * mark when it is there, else the newest pending fix's last commit from the ledger. The mark is a drop box, emptied
 * into the ledger when a run ends and never kept across a restart, so reading it alone said "no fix is marked to push"
 * three times for fixes Concierge held all along, and CI stayed red. `ledger`: that PR's fixes.
 */
export function fixTip(refSha: string | undefined, ledger: Fix[]): { sha?: string; from: 'ref' | 'ledger' | 'none' } {
  if (refSha) return { sha: refSha, from: 'ref' }
  const sha = ledger
    .filter((f) => f.state === 'pending' && f.commits.length)
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)
    ?.commits.at(-1)
  return sha ? { sha, from: 'ledger' } : { from: 'none' }
}
/**
 * The same, in a clone: a mark that is gone is put back from the ledger when its commit is still there (so every
 * reader of the mark finds it again). Its commit gone too (another machine made it, or the clone was pruned) is said
 * as exactly that, never as "no fix is marked".
 */
export async function fixTipIn(
  dir: string,
  head: string,
  ledger: Fix[],
): Promise<{ sha?: string; from: 'ref' | 'ledger' | 'none'; gone?: string }> {
  const git = gitIn(dir),
    ref = `${FIX_REF}${head}`
  // the last thing marked for it, of either kind
  const marks = (
    await git(['for-each-ref', '--sort=-refname', '--format=%(refname) %(objectname)', SUBMITTED, ref]).catch(() => '')
  ).split('\n')
  const last = marks.map((l) => l.split(' ')).find(([r]) => r && headOf(r) === head)
  const tip = fixTip(last?.[1], ledger)
  if (tip.from !== 'ledger') return tip
  if (
    !(await git(['cat-file', '-e', `${tip.sha}^{commit}`]).then(
      () => true,
      () => false,
    ))
  )
    return { from: 'none', gone: `the fix commit ${tip.sha!.slice(0, 9)} is no longer in the clone` }
  await git(['update-ref', ref, tip.sha!]).catch(() => {}) // put back; a clone that can't take it still has the commit
  return tip
}
