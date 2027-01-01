// Early conflict detection: would these two branches merge? Answered with `git merge-tree --write-tree`, which merges
// in memory (it writes objects, never a checkout, index or ref), so it is safe next to a live worktree and an agent.
import { git } from '../atlas.ts'

export type Prediction = { clean: true } | { clean: false; files: string[] } | { error: string }
export type ConflictPair = { a: string; b: string; files: string[] }
export type StackPrediction = {
  base: ConflictPair[] // a branch against the base's newest tip (b is the base)
  siblings: ConflictPair[] // two branches that do not contain each other
  errors: string[]
}

/**
 * `git merge-tree --write-tree --name-only -z` prints `<tree oid>\0`, then (only on conflict) each conflicted path
 * followed by `\0`, then an empty entry, then the informational messages. Exit 0 is clean, 1 is conflicts, more is an error.
 */
export function parseMergeTree(stdout: string): string[] {
  const parts = stdout.split('\0')
  const files: string[] = []
  for (const f of parts.slice(1)) {
    if (f === '') break
    if (!files.includes(f)) files.push(f)
  }
  return files
}

export async function predictConflict(repoDir: string, ours: string, theirs: string): Promise<Prediction> {
  try {
    await git(repoDir, 'merge-tree', '--write-tree', '--name-only', '-z', ours, theirs)
    return { clean: true }
  } catch (e) {
    const err = e as { code?: unknown; stdout?: string; stderr?: string; message?: string }
    // a bad ref also exits 1 (git 2.55) but prints no tree id on stdout: that is an error, not a conflict
    if (err.code === 1 && /^[0-9a-f]{40,64}\0/.test(String(err.stdout ?? '')))
      return { clean: false, files: parseMergeTree(String(err.stdout)) }
    return { error: String(err.stderr || err.message || e).trim() }
  }
}

const contains = (repoDir: string, ancestor: string, rev: string) =>
  git(repoDir, 'merge-base', '--is-ancestor', ancestor, rev).then(
    () => true,
    () => false,
  )

/** Each branch against the base's newest tip, and each pair of branches where neither contains the other (a stack's own chain is skipped). */
export async function predictStack(repoDir: string, base: string, branches: string[]): Promise<StackPrediction> {
  const out: StackPrediction = { base: [], siblings: [], errors: [] }
  const note = (a: string, b: string, p: Prediction) => {
    if ('error' in p) out.errors.push(`${a} + ${b}: ${p.error}`)
    return p
  }
  for (const br of branches) {
    const p = note(br, base, await predictConflict(repoDir, br, base))
    if ('files' in p) out.base.push({ a: br, b: base, files: p.files })
  }
  for (let i = 0; i < branches.length; i++)
    for (let j = i + 1; j < branches.length; j++) {
      const [a, b] = [branches[i], branches[j]]
      if ((await contains(repoDir, a, b)) || (await contains(repoDir, b, a))) continue
      const p = note(a, b, await predictConflict(repoDir, a, b))
      if ('files' in p) out.siblings.push({ a, b, files: p.files })
    }
  return out
}
