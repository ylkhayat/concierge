// Publish's fixes without a checkout: each PR's fixes go on through a scratch index (git apply --cached) inside git's object
// store, so nothing but objects is written. A fix that doesn't apply is left out and said (it goes back to its PR's agent,
// never holding the push). What sits above a PR that moved is restacked afterwards by gh stack (ghstack.ts rebaseStack).
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Fix } from './fixes.ts'
import { assertCommand } from '../publish.ts'
import { onText } from '../chunks.ts'

export type Outcome = { id: string; state: 'landed' | 'spent' | 'failed'; why?: string }
type R = { code: number; out: string; err: string }

// git without hooks (a Publish is git's own work: the repository's husky has nothing to check here); never rejects
export function run(cwd: string, args: string[], o: { env?: NodeJS.ProcessEnv; input?: string } = {}): Promise<R> {
  // a push asks the switch first (publish.ts): Publish's click is its grant
  try {
    assertCommand('git', args)
  } catch (e) {
    return Promise.resolve({ code: 1, out: '', err: (e as Error).message })
  }
  return new Promise((done) => {
    // stdin only when there is something to give: a git that exits before reading it (most do) is EPIPE otherwise
    const c = spawn('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      env: o.env ?? process.env,
      stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    })
    let out = '',
      err = ''
    onText(c.stdout!, (d) => {
      out += d
    })
    onText(c.stderr!, (d) => {
      err += d
    })
    c.on('error', (e) => done({ code: 1, out, err: err + e.message }))
    c.on('close', (code) => done({ code: code ?? 1, out, err }))
    if (c.stdin) {
      c.stdin.on('error', () => {})
      c.stdin.end(o.input)
    }
  })
}
export const must = async (cwd: string, args: string[], o?: { env?: NodeJS.ProcessEnv; input?: string }) => {
  const r = await run(cwd, args, o)
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.err.trim().split('\n').slice(-2).join(' ')}`)
  return r.out.trim()
}

/** One fix (its patch text, one or more commits) on `base`, through a scratch index: the new tip, spent when nothing of
 *  it is new, failed when a commit doesn't apply (nothing of the fix lands then). */
export async function applyInMemory(
  repo: string,
  base: string,
  fix: { patch: string },
): Promise<{ sha: string; state: Outcome['state']; why?: string }> {
  const tmp = mkdtempSync(join(tmpdir(), 'land-'))
  try {
    const mails = join(tmp, 'mail'),
      env = { ...process.env, GIT_INDEX_FILE: join(tmp, 'index') }
    mkdirSync(mails)
    writeFileSync(join(tmp, 'fix.patch'), fix.patch.endsWith('\n') ? fix.patch : `${fix.patch}\n`)
    await must(repo, ['mailsplit', `-o${mails}`, join(tmp, 'fix.patch')])
    let cur = base
    for (const m of readdirSync(mails).sort()) {
      const msg = join(tmp, 'msg'),
        diff = join(tmp, 'diff')
      const info = await must(repo, ['mailinfo', msg, diff], { input: readFileSync(join(mails, m), 'utf8') })
      const head = Object.fromEntries(
        info.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]),
      )
      if (!statSync(diff).size) continue // a commit that changes nothing
      await must(repo, ['read-tree', cur], { env })
      const ap = await run(repo, ['apply', '--cached', '--3way', diff], { env })
      // doesn't apply: when undoing it does, the change is already there (a restack or the agent carried it over)
      if (ap.code !== 0 && (await run(repo, ['apply', '--cached', '-R', '--check', diff], { env })).code === 0) continue
      if (ap.code !== 0)
        return {
          sha: base,
          state: 'failed',
          why: `"${head.Subject}" doesn't apply to the PR as it is now: ${ap.err.trim().split('\n').slice(-1)[0] ?? ''}`,
        }
      const tree = await must(repo, ['write-tree'], { env })
      if (tree === (await must(repo, ['rev-parse', `${cur}^{tree}`]))) continue // already there
      const body = readFileSync(msg, 'utf8').trim()
      cur = await must(repo, ['commit-tree', tree, '-p', cur, '-F', '-'], {
        input: `${head.Subject}${body ? `\n\n${body}` : ''}\n`,
        env: { ...process.env, GIT_AUTHOR_NAME: head.Author, GIT_AUTHOR_EMAIL: head.Email, GIT_AUTHOR_DATE: head.Date },
      })
    }
    return { sha: cur, state: cur === base ? 'spent' : 'landed' }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Land the fixes (each with its patch text): each PR's on its own tip (a held rebase's result when there is one), then every PR that changed in one
 *  atomic push, each branch under a lease on the sha it was built from. Says what each step took. */
export async function landFixes(
  repo: string,
  chain: { number: number; head: string; at?: { from: string; to: string } }[],
  fixes: Fix[][],
  say: (s: string) => void,
) {
  const t0 = Date.now(),
    secs = (t: number) => `${((Date.now() - t) / 1000).toFixed(1)}s`
  await must(repo, ['fetch', '-q', 'origin', ...new Set(chain.map((p) => p.head))])
  const old = await Promise.all(chain.map((p) => must(repo, ['rev-parse', `refs/remotes/origin/${p.head}`])))
  say(`Fetched ${chain.length} branches in ${secs(t0)}`)
  const t1 = Date.now(),
    fresh: string[] = [],
    outcomes: Outcome[] = []
  for (const [i, p] of chain.entries()) {
    // a PR rebased here and held (its rebase came before this Publish in a plan): built from the rebased commit, pushed over GitHub's
    let cur = p.at?.from === old[i] ? p.at.to : old[i]
    for (const f of fixes[i]) {
      // (its text gone is never "nothing to land": left out and said, and made again from its commits: fixes.ts repair)
      const r: Awaited<ReturnType<typeof applyInMemory>> =
        f.patch === undefined
          ? { sha: cur, state: 'failed', why: `the patch of "${f.subjects[0] ?? f.id}" is missing` }
          : await applyInMemory(repo, cur, { patch: f.patch })
      outcomes.push({ id: f.id, state: r.state, ...(r.why && { why: r.why }) })
      if (r.state === 'landed') cur = r.sha
    }
    fresh.push(cur)
  }
  const moved = chain.flatMap((p, i) => (fresh[i] !== old[i] ? [{ p, from: old[i], to: fresh[i] }] : []))
  say(`Applied ${outcomes.filter((o) => o.state === 'landed').length} fix(es) in ${secs(t1)}, without a checkout`)
  if (moved.length) {
    const t2 = Date.now()
    await must(repo, [
      'push',
      '-q',
      '--atomic',
      'origin',
      ...moved.map((m) => `--force-with-lease=refs/heads/${m.p.head}:${m.from}`),
      ...moved.map((m) => `${m.to}:refs/heads/${m.p.head}`),
    ])
    say(`Pushed ${moved.length} branch(es) in ${secs(t2)}; ${secs(t0)} in all`)
  }
  return { old, fresh, outcomes, moved }
}
