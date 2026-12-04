// Fix marks (side.ts fixRef) are refs in a machine's clone, and a run may run on any machine. When one ends on another
// machine, its marks come here, to the control plane, where Publish lands from: the worker hands them over as a git
// bundle (`marksOut`), this machine takes each one that is new or moves its own forward (`pullMarks`), and the worker
// then drops what it handed over (`marksDrop`). So it doesn't matter where a run ran.
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { FIX_REF } from './side.ts'

const run = promisify(execFile)
const git = (cwd: string, ...args: string[]) => run('git', args, { cwd, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }).then((r) => r.stdout.trim())
const isAnc = (cwd: string, a: string, b: string) => git(cwd, 'merge-base', '--is-ancestor', a, b).then(() => true, () => false)
const list = async (cwd: string) => (await git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', FIX_REF)).split('\n').filter(Boolean).map((l) => l.split(' ') as [string, string])

/** The worker's side: its marks, and a bundle of what GitHub doesn't have (none: every mark is already on GitHub). */
export async function marksOut(dir: string): Promise<{ refs: [string, string][]; data?: string }> {
  const refs = await list(dir)
  if (!refs.length) return { refs }
  const tmp = mkdtempSync(join(tmpdir(), 'marks-')), f = join(tmp, 'marks.bundle')
  try {
    // ponytail: a bundle over JSON as base64; fine for fix commits, a stream if marks ever carry big binaries
    const made = await git(dir, 'bundle', 'create', f, ...refs.map((r) => r[0]), '--not', '--remotes=origin').then(() => true, () => false)
    return { refs, ...(made && { data: readFileSync(f).toString('base64') }) }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

/** The worker's side, after: drop the marks the control plane took (only if they are still what it handed over). */
export async function marksDrop(dir: string, refs: [string, string][]) {
  for (const [ref, sha] of refs) if (ref.startsWith(FIX_REF)) await git(dir, 'update-ref', '-d', ref, sha).catch(() => {})
}

/** This machine's side: take the marks a worker handed over. A mark is taken when it is new here or moves this one
 * forward; one already in GitHub's history is spent. Both are dropped there; a mark that went another way than this
 * one stays on the worker (said, not lost). Returns what was taken. */
export async function takeMarks(dir: string, out: { refs: [string, string][]; data?: string }, log: (s: string) => void = () => {}): Promise<{ took: string[]; drop: [string, string][] }> {
  const took: string[] = [], drop: [string, string][] = []
  if (!out.refs.length) return { took, drop }
  const tmp = mkdtempSync(join(tmpdir(), 'marks-'))
  try {
    if (out.data) {
      // the bundle leaves out what GitHub has: fetch that first, so its prerequisites are here
      await git(dir, 'fetch', '-q', 'origin').catch(() => {})
      const f = join(tmp, 'marks.bundle'); writeFileSync(f, Buffer.from(out.data, 'base64'))
      await git(dir, 'fetch', '-q', f, `+${FIX_REF}*:refs/concierge/incoming/*`)
    }
    const mine = new Map(await list(dir))
    for (const [ref, sha] of out.refs) {
      const have = await git(dir, 'cat-file', '-e', `${sha}^{commit}`).then(() => true, () => false)
      if (!have) { log(`${ref}: its commit didn't come over; left on the other machine`); continue }
      const here = mine.get(ref)
      // already in GitHub's history (landed, or nothing new): spent, not brought over
      if (!here && (await git(dir, 'branch', '-r', '--contains', sha).catch(() => ''))) { drop.push([ref, sha]); continue }
      if (here === sha || (here && await isAnc(dir, sha, here))) { drop.push([ref, sha]); continue } // already here, or behind
      if (!here || await isAnc(dir, here, sha)) { await git(dir, 'update-ref', ref, sha); took.push(ref); drop.push([ref, sha]); continue }
      log(`${ref}: the other machine's mark went another way than this one's; both kept`)
    }
  } finally {
    for (const [ref] of await git(dir, 'for-each-ref', '--format=%(refname)', 'refs/concierge/incoming/').then((o) => o.split('\n').filter(Boolean).map((r) => [r]), () => [])) await git(dir, 'update-ref', '-d', ref).catch(() => {})
    rmSync(tmp, { recursive: true, force: true })
  }
  return { took, drop }
}

// the pulls going on, per repository: Publish waits for them, or it lands without the marks a run just made
const pulling = new Map<string, Promise<unknown>>()
export const marksSettled = (repo: string) => pulling.get(repo) ?? Promise.resolve()

/** Bring a worker's marks for one repository here (after a run of it ended there). Never throws. */
export function pullMarks(o: { repo: string; dir: string; ask: <T>(what: string, input: unknown) => Promise<T>; log?: (s: string) => void }) {
  const p = (pulling.get(o.repo) ?? Promise.resolve()).then(async () => {
    const out = await o.ask<{ refs: [string, string][]; data?: string }>('marks-out', { repo: o.repo })
    const { took, drop } = await takeMarks(o.dir, out, o.log)
    if (drop.length) await o.ask('marks-drop', { repo: o.repo, refs: drop })
    if (took.length) o.log?.(`Brought ${took.length} fix mark${took.length === 1 ? '' : 's'} over from the machine the run used: ${took.map((r) => r.slice(FIX_REF.length)).join(', ')}`)
  }).catch((e: Error) => o.log?.(`Couldn't bring the fix marks over: ${e.message}`))
  pulling.set(o.repo, p)
  return p
}
