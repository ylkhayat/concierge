// Publish without a checkout (git 2.44+): each PR's fixes go on through a scratch index (git apply --cached), and the PRs
// above are restacked with `git replay`, all inside git's object store. Nothing but objects is written, so a stack of 27
// lands in seconds instead of a checkout per PR. A fix that doesn't apply is left out and said (it goes back to its PR's
// agent, never holding the push). A PR that conflicts when restacked stays on the old copy of the PR below (said, to rebase
// by hand); its fixes and those above still land. No agent ever resolves anything inside a Publish.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Fix } from './fixes.ts'
import { assertCommand } from './publish.ts'

export type Outcome = { id: string; state: 'landed' | 'spent' | 'failed'; why?: string }
type R = { code: number; out: string; err: string }

// git without hooks (a Publish is git's own work: the repository's husky has nothing to check here); never rejects
function run(cwd: string, args: string[], o: { env?: NodeJS.ProcessEnv; input?: string } = {}): Promise<R> {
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
    c.stdout!.on('data', (d) => {
      out += d
    })
    c.stderr!.on('data', (d) => {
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
const must = async (cwd: string, args: string[], o?: { env?: NodeJS.ProcessEnv; input?: string }) => {
  const r = await run(cwd, args, o)
  if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${r.err.trim().split('\n').slice(-2).join(' ')}`)
  return r.out.trim()
}

// git replay came in 2.44; the image builds a newer git (Dockerfile), a machine without it lands through a worktree
let replayable: Promise<boolean> | undefined
export const canReplay = () =>
  (replayable ??= run('.', ['version']).then((r) => {
    const m = /(\d+)\.(\d+)/.exec(r.out)
    return !!m && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) >= 44))
  }))

/** `from..tip` replayed onto `onto`: the new tip, or undefined on a conflict. replay only reports branches, so the range
 *  ends at a scratch one; 2.44–2.4x print the update, newer ones make it */
async function replay(repo: string, onto: string, from: string, tip: string, tag: string): Promise<string | undefined> {
  if (!(await must(repo, ['rev-list', '--count', `${from}..${tip}`])).match(/^[1-9]/)) return onto // nothing of its own
  const br = `concierge-land/${tag}`
  await must(repo, ['branch', '-f', br, tip])
  try {
    const r = await run(repo, ['replay', '--onto', onto, `${from}..refs/heads/${br}`])
    if (r.code !== 0) return undefined
    const line = r.out.split('\n').find((l) => l.startsWith(`update refs/heads/${br} `))
    return line ? line.split(' ')[2] : await must(repo, ['rev-parse', `refs/heads/${br}`])
  } finally {
    await run(repo, ['branch', '-D', br])
  }
}

/** One fix (its patch text, one or more commits) on `base`, through a scratch index: the new tip, spent when nothing of
 *  it is new, failed when a commit doesn't apply (nothing of the fix lands then). */
export async function applyInMemory(
  repo: string,
  base: string,
  fix: Pick<Fix, 'patch'>,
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

/** Land: fixes on each PR, every PR above one that moved restacked onto it, one atomic push. Says what each step took. */
export async function landInMemory(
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
  let stuck: { number: number; why: string } | undefined
  const contains = (a: string, b: string) => run(repo, ['merge-base', '--is-ancestor', a, b]).then((r) => r.code === 0)
  // a PR rebased here and held (its rebase came before this Publish in a plan): built from the rebased commit, pushed over GitHub's
  const at = old.map((o, i) => (chain[i].at?.from === o ? chain[i].at!.to : o))
  for (const [i, p] of chain.entries()) {
    let cur = at[i]
    if (i > 0 && !(await contains(fresh[i - 1], at[i]))) {
      // where this PR's own commits start: the old tip below when it moved in this run; else the head below it last had
      // (--fork-point, the clone's reflog), so the old copies of the commits below aren't replayed onto their new copies
      const from =
        fresh[i - 1] !== at[i - 1]
          ? at[i - 1]
          : (
              await run(repo, ['merge-base', '--fork-point', `refs/remotes/origin/${chain[i - 1].head}`, at[i]])
            ).out.trim() || (await must(repo, ['merge-base', at[i], fresh[i - 1]]))
      const moved = await replay(repo, fresh[i - 1], from, at[i], `${chain[0].number}-${i}`)
      // conflicts: it stays where it is (on the old #below), its fixes still land, and the ones above follow it
      if (!moved)
        stuck ??= {
          number: p.number,
          why: `#${p.number} conflicts with #${chain[i - 1].number}, so it stays on the old #${chain[i - 1].number}: the rebase takes it from there`,
        }
      else cur = moved
    }
    for (const f of fixes[i]) {
      const r = await applyInMemory(repo, cur, f)
      outcomes.push({ id: f.id, state: r.state, ...(r.why && { why: r.why }) })
      if (r.state === 'landed') cur = r.sha
    }
    fresh.push(cur)
  }
  const moved = chain.flatMap((p, i) => (fresh[i] !== old[i] ? [{ p, from: old[i], to: fresh[i] }] : []))
  say(
    `Applied ${outcomes.filter((o) => o.state === 'landed').length} fix(es) and restacked ${moved.length} PR(s) in ${secs(t1)}, without a checkout`,
  )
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
  return { old, fresh, outcomes, moved, stuck }
}
