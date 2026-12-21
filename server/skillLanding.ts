// Whether a committed skill change reached its source's main, by what really happened rather than by an exact hash: a
// branch cherry-picked by hand, a conflict resolved, a PR squash-merged after main moved all give other text than the
// change made. Landed: its PR merged, its commit on main, or its taken edits in the skill's text now. Dropped: its PR
// closed unmerged, or its branch gone while main doesn't carry it. Else it is still coming. The facts that need git or
// gh are asked through a Probe (skillHealthRun.ts gives the real one; tests their own); the rest is pure.
import type { Hunk } from './skillHealth.ts'
import type { CommitRef, Version } from './skillVersions.ts'

export type Fate = 'landed' | 'dropped' | 'open'
export type PrState = 'OPEN' | 'MERGED' | 'CLOSED'
/** What git and gh say of a commit; undefined: could not tell (offline, no clone), which never decides anything. */
export type Probe = {
  pr: (url: string) => Promise<PrState | undefined>
  branch: (url: string, branch: string) => Promise<boolean | undefined> // url: the source's git link
  ancestor: (url: string, c: { sha: string; base: string }) => Promise<boolean | undefined>
}

// a line compared as words: spacing and case ignored; blank lines are not lines
const norm = (l: string) => l.trim().replace(/\s+/g, ' ').toLowerCase()
const linesOf = (t: string) => t.split('\n').map(norm).filter(Boolean)
// a line matches when it is the same, or (a long one) inside a line that says more: a merge that kept it and added words
const same = (line: string, want: string) => line === want || (want.length >= 20 && line.includes(want))
const has = (text: string[], block: string[]) => {
  if (!block.length) return true
  for (let i = 0; i + block.length <= text.length; i++) if (block.every((l, k) => same(text[i + k], l))) return true
  return false
}

/**
 * Whether the skill's text now carries a change's taken edits. An edit is there when its new lines are (in order) and
 * the lines it took out are gone (those it kept don't count). A conflict resolved by hand rewrites some of them: such
 * an edit still counts when what it took out is gone, as long as at least one edit of the change is there as made.
 * A deleted file: gone. No edit taken: nothing to carry.
 */
export function carried(hunks: Hunk[], files: { path: string; text: string }[]): boolean {
  const taken = hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep')
  if (!taken.length) return false
  const by = new Map(files.map((f) => [f.path, linesOf(f.text)]))
  let exact = 0
  const each = taken.every((h) => {
    const now = by.get(h.file)
    const fresh = h.new.map(norm).filter(Boolean)
    if (!now) return fresh.length ? false : (exact++, true) // the file gone: a cut is carried, an edit is not
    const kept = new Set(fresh)
    const gone = h.old.map(norm).filter((l) => l && !kept.has(l))
    const outGone = !(gone.length && has(now, gone))
    if (outGone && has(now, fresh)) return (exact++, true)
    return outGone && gone.length > 0 // rewritten in a merge: what it took out is gone
  })
  return each && exact > 0
}

/** What the facts say: carried or merged or on main is landed; a closed PR or a gone branch is dropped; else open. */
export function fateOf(f: { carried: boolean; pr?: PrState; ancestor?: boolean; branch?: boolean }): Fate {
  if (f.carried || f.pr === 'MERGED' || f.ancestor) return 'landed'
  if (f.pr === 'CLOSED' || (f.branch === false && f.pr !== 'OPEN')) return 'dropped'
  return 'open'
}

/** Asks only what it must: the text first (no I/O), then the PR, then the commit and the branch. */
export async function fateNow(
  c: CommitRef & { base?: string },
  isCarried: boolean,
  probe: Probe,
  url?: string, // the source's git link: without it, only the PR is asked
): Promise<{ fate: Fate; carried: boolean }> {
  if (isCarried) return { fate: 'landed', carried: true }
  const pr = c.pr ? await probe.pr(c.pr) : undefined
  if (pr === 'MERGED' || pr === 'CLOSED') return { fate: fateOf({ carried: false, pr }), carried: false }
  const ancestor = url ? await probe.ancestor(url, { sha: c.sha, base: c.base ?? 'main' }) : undefined
  const branch = ancestor || !url ? undefined : await probe.branch(url, c.branch)
  return { fate: fateOf({ carried: false, pr, ancestor, branch }), carried: false }
}

/** The version a landed change made, named so: one read as from upstream becomes approved here, by that change. */
export function claim(list: Version[], hash: string, by: CommitRef): Version[] {
  return list.map((v) =>
    v.hash === hash && v.from === 'upstream'
      ? { ...v, from: 'approved', by: { sha: by.sha, branch: by.branch, pr: by.pr, repo: by.repo } }
      : v,
  )
}

type Committed = {
  status: string
  hunks: Hunk[]
  commit?: CommitRef & { base?: string; reverted?: string }
  resultHash?: string
  landed?: string
}
/**
 * A committed proposal's fate, folded into it: landed is said (`landed`), and when the text carries it the version that
 * does is its (`resultHash`, and that version claimed); dropped ends it (status `dropped`). Its skill's versions back.
 */
export async function settleProposal<P extends Committed>(
  p: P,
  now: { hash: string; files: { path: string; text: string }[] },
  versions: Version[],
  probe: Probe,
  url?: string,
  at = new Date().toISOString(),
): Promise<Version[]> {
  if (p.status !== 'committed' || !p.commit || p.commit.reverted || p.landed) return versions
  if (p.resultHash && p.resultHash === now.hash) {
    p.landed = at
    return versions
  }
  const r = await fateNow(p.commit, carried(p.hunks, now.files), probe, url)
  if (r.fate === 'landed') {
    p.landed = at
    if (!r.carried) return versions
    p.resultHash = now.hash
    return claim(versions, now.hash, p.commit)
  }
  if (r.fate === 'dropped') p.status = 'dropped'
  return versions
}
