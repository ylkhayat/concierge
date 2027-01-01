import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { POOL_SCRIPT } from './gate.ts'

// A run holds its worktree while it is alive. On Linux the pool knows that by a process carrying the run's id in its
// environment (gate.ts alive); elsewhere by the lease's age. So each run these tests name has a process of its own.
const held: ChildProcess[] = []
const running = (...runs: string[]) => {
  for (const run of runs)
    held.push(spawn('sleep', ['120'], { env: { ...process.env, CONCIERGE_RUN: run }, stdio: 'ignore' }))
}
after(() => held.forEach((c) => c.kill()))

const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, f: string, s: string) => {
  writeFileSync(join(cwd, f), s)
  git(cwd, 'add', f)
  git(cwd, 'commit', '-qm', f)
}

test('concierge-wt hands out a worktree per run, reuses a given-back one, and keeps what a run left there', () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', '-b', 'b')
  commit(work, 'b.txt', 'b\n')
  git(work, 'push', '-q', 'origin', 'b')
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool')))
  chmodSync(tool, 0o755)
  const take = (ref: string, run: string) =>
    execFileSync(tool, [ref], { cwd: work, encoding: 'utf8', env: { ...process.env, CONCIERGE_RUN: run } }).trim()
  running('r1')
  const one = take('origin/a', 'r1'),
    two = take('origin/b', 'r1')
  assert.notEqual(one, two) // both still leased
  assert.equal(git(one, 'rev-parse', 'HEAD'), git(work, 'rev-parse', 'origin/a'))
  // the run leaves an uncommitted file and gives it back: the next taker gets the same folder, clean, at its ref
  writeFileSync(join(one, 'left.txt'), 'x\n')
  execFileSync(tool, ['done', one], { cwd: work })
  assert.equal(take('origin/b', 'r2'), one)
  assert.equal(git(one, 'rev-parse', 'HEAD'), git(work, 'rev-parse', 'origin/b'))
  assert.equal(git(one, 'status', '--porcelain'), '')
  const kept = git(work, 'for-each-ref', '--format=%(refname)', 'refs/concierge/kept/')
  assert.ok(kept, 'what it left is kept')
  assert.equal(git(work, 'show', `${kept}:left.txt`), 'x')
})

test('a worktree starts from its branch as GitHub has it now, and as it was when GitHub is out of reach', () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work'),
    other = join(root, 'other'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(root, 'clone', '-q', '-b', 'a', origin, other)
  commit(other, 'a2.txt', 'pushed from elsewhere\n')
  git(other, 'push', '-q', 'origin', 'a')
  const now = git(other, 'rev-parse', 'HEAD')
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool')))
  chmodSync(tool, 0o755)
  const take = () =>
    execFileSync(tool, ['origin/a'], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  assert.equal(git(take(), 'rev-parse', 'HEAD'), now)
  git(work, 'remote', 'set-url', 'origin', join(root, 'gone.git'))
  assert.equal(git(take(), 'rev-parse', 'HEAD'), now)
})

test('concierge-wt takes the free worktree closest to the ref, and waits for one when the pool is full', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'develop')
  for (let i = 0; i < 20; i++) commit(work, `d${i}.txt`, `${i}\n`)
  git(work, 'push', '-q', 'origin', 'develop')
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', '-b', 'b')
  commit(work, 'b.txt', 'b\n')
  git(work, 'push', '-q', 'origin', 'b')
  const other = git(work, 'rev-list', '--max-parents=0', 'HEAD') // far away: the first commit
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool'), 2))
  chmodSync(tool, 0o755)
  const take = (ref: string, run: string) =>
    execFileSync(tool, [ref], { cwd: work, encoding: 'utf8', env: { ...process.env, CONCIERGE_RUN: run } }).trim()
  running('r1', 'r2', 'r3')
  const far = take(other, 'r1'),
    near = take('origin/a', 'r1')
  execFileSync(tool, ['done', far], { cwd: work })
  execFileSync(tool, ['done', near], { cwd: work })
  assert.equal(take('origin/b', 'r2'), near) // b is one file from a; the other is twenty away
  // both leased now (near by r2, then far by r3): a fourth waits until one is given back
  assert.equal(take('origin/develop', 'r3'), far)
  const { execFile } = await import('node:child_process')
  const waiting = new Promise<string>((ok, no) =>
    execFile(tool, ['origin/a'], { cwd: work, env: { ...process.env, CONCIERGE_RUN: 'r4' } }, (e, out) =>
      e ? no(e) : ok(out.trim()),
    ),
  )
  setTimeout(() => execFileSync(tool, ['done', near], { cwd: work }), 1000)
  assert.equal(await waiting, near)
})

test('concierge-wt shrink removes free worktrees past the warm ones, never a leased one', () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool')))
  chmodSync(tool, 0o755)
  const take = (run: string) =>
    execFileSync(tool, ['origin/a'], {
      cwd: work,
      encoding: 'utf8',
      env: { ...process.env, CONCIERGE_RUN: run },
    }).trim()
  running('r1')
  const ws = [take('r1'), take('r1'), take('r1'), take('r1')]
  for (const w of ws.slice(0, 3)) execFileSync(tool, ['done', w], { cwd: work })
  execFileSync(tool, ['shrink', '1', '0'], { cwd: work }) // keep 1, idle 0 minutes
  const left = git(work, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((l) => l.startsWith('worktree ') && l.includes('/pool/'))
    .map((l) => l.slice(9))
  assert.deepEqual(
    left.map((p) => p.split('/').pop()),
    ['4'],
  ) // the leased one stays, though it's the highest
})

test("a worktree the server took is free once it restarts, even when the new server has the old one's pid", () => {
  const root = mkdtempSync(join(tmpdir(), 'pool-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool')))
  chmodSync(tool, 0o755)
  const take = (boot: string) =>
    execFileSync(tool, ['origin/a'], {
      cwd: work,
      encoding: 'utf8',
      env: { ...process.env, CONCIERGE_RUN: `srv-${boot}`, CONCIERGE_BOOT: boot },
    }).trim()
  const held = take('old')
  assert.notEqual(take('old'), held) // the same server: still its own
  assert.equal(take('new'), held) // a restart cut it: free
})

test('the pool keeps 5 for the whole machine: the repository used last first, the rest share what is left', async () => {
  const { allot } = await import('./gate.ts')
  const k = allot(
    [
      { clone: '/c/desk', n: 2, last: 1 },
      { clone: '/c/mono', n: 4, last: 9 },
      { clone: '/c/other', n: 3, last: 5 },
    ],
    5,
  )
  assert.deepEqual([k.get('/c/mono'), k.get('/c/other'), k.get('/c/desk')], [4, 1, 0])
  assert.equal(allot([{ clone: '/c/a', n: 2, last: 0 }], 5).get('/c/a'), 2) // under the limit: all kept
})
