// A worktree follows its branch and hands its work over (pool.ts POOL_SCRIPT: sync, submit), on a real stack: develop,
// PR a on it, PR b on a. "elsewhere" is another machine, or Publish, pushing to the same branches.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { drain, record, taken, type Fix } from './fixes.ts'
import { POOL_SCRIPT } from './pool.ts'

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'rd-sync-')))
after(() => rmSync(tmp, { recursive: true, force: true }))
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
const put = (cwd: string, f: string, text: string, message = f) => {
  writeFileSync(join(cwd, f), text)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', message)
  return git(cwd, 'rev-parse', 'HEAD')
}
const read = (cwd: string, f: string) => readFileSync(join(cwd, f), 'utf8')
function stack(name: string) {
  const root = mkdtempSync(join(tmp, `${name}-`)),
    hub = join(root, 'hub.git'),
    elsewhere = join(root, 'elsewhere'),
    clone = join(root, 'clone'),
    tool = join(root, 'concierge-wt')
  git(root, 'init', '-q', '--bare', '-b', 'develop', hub)
  git(root, 'clone', '-q', hub, elsewhere)
  git(elsewhere, 'checkout', '-q', '-B', 'develop')
  put(elsewhere, 'base.ts', 'base\n')
  git(elsewhere, 'checkout', '-q', '-b', 'a')
  put(elsewhere, 'a.ts', 'a1\n')
  git(elsewhere, 'checkout', '-q', '-b', 'b')
  put(elsewhere, 'b.ts', 'b1\nkeep\n')
  git(elsewhere, 'push', '-q', 'origin', 'develop', 'a', 'b')
  git(root, 'clone', '-q', hub, clone)
  writeFileSync(tool, POOL_SCRIPT(join(root, 'pool')))
  chmodSync(tool, 0o755)
  const wt = (...args: string[]) => {
    const r = spawnSync(tool, args, { cwd: clone, encoding: 'utf8', env: { ...process.env, CONCIERGE_RUN: '' } })
    return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
  }
  /** a changes, and b is put on it again: every commit of b is a new one (what Publish does to a stack). */
  const restack = (b = 'b1\nkeep\n') => {
    const old = git(elsewhere, 'rev-parse', 'a')
    git(elsewhere, 'checkout', '-q', 'a')
    put(elsewhere, 'a.ts', 'a2\n', 'a changed')
    git(elsewhere, 'checkout', '-q', 'b')
    git(elsewhere, 'rebase', '-q', '--onto', 'a', old, 'b')
    if (b !== read(elsewhere, 'b.ts')) put(elsewhere, 'b.ts', b, 'b changed')
    git(elsewhere, 'push', '-q', '-f', 'origin', 'a', 'b')
    return git(elsewhere, 'rev-parse', 'b')
  }
  return { clone, elsewhere, wt, restack, take: (ref: string) => wt(ref).out }
}
/** What Concierge collects: each mark, its branch and the commits it holds. */
const handed = async (clone: string) =>
  (await drain(clone)).map(
    (x) => `${x.head}: ${'subjects' in x.got ? x.got.subjects.join(', ') : JSON.stringify(x.got)}`,
  )
const own = (w: string, branch: string) =>
  git(w, 'log', '--format=%s', `origin/${branch}..HEAD`).split('\n').filter(Boolean)

test('a stack put together again under a worktree: only its own work is carried, open changes stay open', async () => {
  const { clone, wt, restack, take } = stack('restack')
  const w = take('origin/b')
  put(w, 'mine.ts', 'mine\n', 'my fix')
  writeFileSync(join(w, 'b.ts'), 'b1\nkeep\nopen\n')
  writeFileSync(join(w, 'new.ts'), 'new\n')
  const tip = restack()
  const r = wt('sync', w)
  assert.equal(r.code, 0, r.err)
  assert.equal(git(w, 'merge-base', 'HEAD', 'origin/b'), tip)
  assert.deepEqual(own(w, 'b'), ['my fix'])
  assert.equal(read(w, 'a.ts'), 'a2\n')
  assert.equal(git(w, 'status', '--porcelain'), 'M b.ts\n?? new.ts')
  assert.match(wt('sync', w).out, /as it is now/) // nothing more to do
  // handed over: refused while something is not committed, then exactly its own commit, on the branch as it is
  const no = wt('submit', w)
  assert.equal(no.code, 2)
  assert.match(no.err, /b\.ts/)
  git(w, 'commit', '-qam', 'the open one')
  const yes = wt('submit', '--done', w)
  assert.match(yes.out, /submitted for b: 2 commit/)
  assert.match(yes.err, /not handed over:\s+new\.ts/)
  assert.deepEqual(await handed(clone), ['b: my fix, the open one'])
})

test('submit brings it forward first; with nothing of its own there is nothing to hand over', async () => {
  const { clone, wt, restack, take } = stack('submit')
  const w = take('origin/b')
  assert.match(wt('submit', w).out, /nothing to hand over/)
  put(w, 'mine.ts', 'mine\n', 'my fix')
  const tip = restack()
  assert.equal(wt('submit', w).code, 0)
  assert.equal(git(w, 'rev-parse', 'HEAD~1'), tip)
  assert.deepEqual(await handed(clone), ['b: my fix'])
  assert.equal(take('origin/b') === w, false) // still its own until it is given back
})

test('a conflict stops it with the files, goes on once they are settled, and is settled by itself the next time', () => {
  const { wt, restack, take, elsewhere } = stack('conflict')
  const one = take('origin/b'),
    two = take('origin/b'),
    three = take('origin/b')
  for (const w of [one, two, three]) put(w, 'b.ts', 'mine\nkeep\n', 'my fix')
  writeFileSync(join(one, 'open.ts'), 'open\n')
  const before = git(one, 'rev-parse', 'HEAD')
  restack('theirs\nkeep\n')
  const stopped = wt('submit', one)
  assert.equal(stopped.code, 3)
  assert.match(stopped.err, /"my fix" conflicts with it in:\s+b\.ts/)
  assert.equal(wt('submit', one).code, 3) // still not settled
  // back to how it was, whole
  assert.equal(wt('sync', '--undo', one).code, 0)
  assert.equal(git(one, 'rev-parse', 'HEAD'), before)
  assert.equal(git(one, 'status', '--porcelain'), '?? open.ts')
  // settled, with no git of the agent's own
  assert.equal(wt('sync', one).code, 3)
  writeFileSync(join(one, 'b.ts'), 'theirs and mine\nkeep\n')
  const on = wt('sync', one)
  assert.equal(on.code, 0, on.err)
  assert.deepEqual(own(one, 'b'), ['my fix'])
  assert.equal(git(one, 'status', '--porcelain'), '?? open.ts')
  // the same conflict in another worktree: nobody is asked
  const same = wt('submit', two)
  assert.equal(same.code, 0, same.err)
  assert.equal(read(two, 'b.ts'), 'theirs and mine\nkeep\n')
  assert.match(same.err, /b\.ts was in this same conflict before/)
  // another conflict in the same file is not that one: it stops
  git(elsewhere, 'checkout', '-q', 'b')
  put(elsewhere, 'b.ts', 'theirs again\nkeep\n')
  git(elsewhere, 'push', '-q', 'origin', 'b')
  assert.equal(wt('sync', three).code, 3)
})

test('GitHub out of reach, no branch, and a worktree on a branch of its own', () => {
  const { clone, wt, restack, take } = stack('edges')
  const w = take('origin/b')
  put(w, 'mine.ts', 'mine\n', 'my fix')
  const at = take(git(clone, 'rev-parse', 'origin/develop'))
  assert.equal(wt('sync', at).code, 2) // taken at a commit: for no branch
  // one made outside the pool, on its branch
  const out = join(clone, '..', 'own')
  git(clone, 'worktree', 'add', '-q', '-b', 'a', out, 'origin/a')
  put(out, 'x.ts', 'x\n', 'mine on a')
  restack()
  assert.equal(wt('submit', out).code, 0)
  assert.equal(read(out, 'a.ts'), 'a2\n')
  assert.deepEqual(own(out, 'a'), ['mine on a'])
  git(clone, 'remote', 'set-url', 'origin', join(tmp, 'gone.git'))
  const r = wt('submit', w)
  assert.equal(r.code, 0)
  assert.match(r.err, /could not be asked/)
  assert.ok(existsSync(w))
})

test('two fixes for one PR, one after the other in the same worktree or side by side: both arrive', async () => {
  const { clone, wt, take } = stack('two')
  const w = take('origin/b')
  put(w, 'one.ts', '1\n', 'fix one')
  assert.equal(wt('submit', '--done', w).code, 0)
  const again = take('origin/b')
  assert.equal(again, w) // the same slot
  put(again, 'two.ts', '2\n', 'fix two')
  assert.equal(wt('submit', again).code, 0)
  const beside = take('origin/b')
  put(beside, 'three.ts', '3\n', 'fix three')
  assert.equal(wt('submit', '--done', beside).code, 0)
  // the same worktree once more: its own mark moves, and stays one
  put(again, 'two.ts', '22\n', 'fix two, better')
  assert.equal(wt('submit', '--done', again).code, 0)
  assert.deepEqual(await handed(clone), ['b: fix one', 'b: fix two, fix two, better', 'b: fix three'])
  const ledger: Record<string, Fix> = {}
  const marks = await drain(clone)
  for (const m of marks) assert.equal(typeof record(ledger, 'o/r#2', m.head, m.got), 'object')
  await taken(clone, marks)
  assert.deepEqual(await drain(clone), [])
})

test('nothing half done is taken for its work: a merge, a cherry-pick, a rebase of its own are said, and left alone', () => {
  const { wt, restack, take } = stack('half')
  const w = take('origin/b')
  put(w, 'mine.ts', 'mine\n', 'my fix')
  git(w, 'branch', 'side', 'origin/develop~0')
  git(w, 'checkout', '-q', 'side')
  put(w, 'side.ts', 'side\n')
  git(w, 'checkout', '-q', '--detach', 'side@{1}')
  git(w, 'checkout', '-q', '--detach', 'origin/b')
  put(w, 'mine.ts', 'mine\n', 'my fix')
  git(w, 'merge', '-q', '--no-commit', '--no-ff', 'side')
  writeFileSync(join(w, 'b.ts'), 'edited\n')
  restack()
  const r = wt('sync', w)
  assert.equal(r.code, 2)
  assert.match(r.err, /a merge is under way/)
  assert.equal(read(w, 'b.ts'), 'edited\n')
  git(w, 'commit', '-qam', 'merged')
  assert.match(wt('submit', w).err, /a merge commit of yours/)
  git(w, 'reset', '-q', '--hard', 'HEAD~1')
  // a rebase it started itself is never continued for it
  git(w, 'fetch', '-q', 'origin')
  put(w, 'a.ts', 'clash\n', 'clash')
  assert.throws(() => git(w, 'rebase', '-q', 'origin/a'))
  assert.match(wt('submit', w).err, /a rebase of your own/)
})

test('markers left in, or a conflict with none that nobody looked at, are not settled', async () => {
  const { clone, wt, take, elsewhere, restack } = stack('markers')
  const w = take('origin/b')
  put(w, 'b.ts', 'mine\nkeep\n', 'my fix')
  restack('theirs\nkeep\n')
  assert.equal(wt('sync', w).code, 3)
  git(w, 'add', '-A') // "settled", with the markers in it
  assert.match(wt('submit', w).err, /not settled yet/)
  writeFileSync(join(w, 'b.ts'), read(w, 'b.ts').replace(/^<<<<<<<.*\n/m, ''))
  assert.equal(wt('submit', w).code, 3) // half of one is still one
  // settling it took a change in another file too: that is part of it
  writeFileSync(join(w, 'b.ts'), 'both\nkeep\n')
  writeFileSync(join(w, 'a.ts'), 'a2, adapted\n')
  assert.equal(wt('submit', '--done', w).code, 0)
  assert.deepEqual(await handed(clone), ['b: my fix'])
  // changed here, deleted there: no markers, so it is asked until somebody says which
  const v = take('origin/b')
  put(v, 'b.ts', 'mine again\nkeep\n', 'my second')
  git(elsewhere, 'checkout', '-q', 'b')
  rmSync(join(elsewhere, 'b.ts'))
  git(elsewhere, 'commit', '-qam', 'b.ts goes')
  git(elsewhere, 'push', '-q', 'origin', 'b')
  assert.equal(wt('submit', v).code, 3)
  assert.equal(wt('submit', v).code, 3)
  git(v, 'add', 'b.ts') // kept, on purpose
  assert.equal(wt('submit', v).code, 0)
  assert.deepEqual(own(v, 'b'), ['my second'])
})

test('a sync ended with git itself: what was open is open again, and is not handed over', async () => {
  const { clone, wt, restack, take } = stack('byhand')
  const w = take('origin/b')
  put(w, 'b.ts', 'mine\nkeep\n', 'my fix')
  writeFileSync(join(w, 'debug.log'), 'x\n')
  writeFileSync(join(w, 'a.ts'), 'a1\nopen\n')
  restack('theirs\nkeep\n')
  assert.equal(wt('sync', w).code, 3)
  writeFileSync(join(w, 'b.ts'), 'both\nkeep\n')
  // the next stop is its open change to a.ts, settled and then submitted: still not committed, so not handed over
  assert.equal(wt('sync', w).code, 3)
  writeFileSync(join(w, 'a.ts'), 'a2\nopen\n')
  const r = wt('submit', w)
  assert.equal(r.code, 2)
  assert.match(r.err, /commit these first[^]*a\.ts/)
  assert.equal(git(w, 'status', '--porcelain'), 'M a.ts\n?? debug.log')
  git(w, 'checkout', '-q', 'a.ts')
  assert.equal(wt('submit', w).code, 0)
  assert.deepEqual(await handed(clone), ['b: my fix'])
})

test('undo is exact, staged state and all, and forgets what was settled on the way', () => {
  const { wt, restack, take } = stack('undo')
  const w = take('origin/b')
  put(w, 'b.ts', 'mine\nkeep\n', 'my fix')
  put(w, 'b.ts', 'mine 2\nkeep\n', 'my second')
  writeFileSync(join(w, 'mine.ts'), 'staged\n')
  git(w, 'add', 'mine.ts')
  writeFileSync(join(w, 'mine.ts'), 'and more\n')
  const before = [
    git(w, 'rev-parse', 'HEAD'),
    git(w, 'status', '--porcelain'),
    git(w, 'show', ':mine.ts'),
    read(w, 'mine.ts'),
  ]
  restack('theirs\nkeep\n')
  assert.equal(wt('sync', w).code, 3)
  writeFileSync(join(w, 'b.ts'), 'wrong\nkeep\n')
  assert.equal(wt('sync', w).code, 3) // the second commit
  assert.equal(wt('sync', w, '--undo').code, 0) // (the words in either order)
  assert.deepEqual(
    [git(w, 'rev-parse', 'HEAD'), git(w, 'status', '--porcelain'), git(w, 'show', ':mine.ts'), read(w, 'mine.ts')],
    before,
  )
  assert.match(wt('sync', w).err, /my fix" conflicts/) // asked again: the wrong answer is not remembered
  assert.equal(wt('sync', '--wat', w).code, 2)
})

test('a commit of the PR changed by the agent, or landed already, is not carried twice', async () => {
  const { clone, wt, take, elsewhere, restack } = stack('whose')
  const w = take('origin/b')
  writeFileSync(join(w, 'b.ts'), 'b1 amended\nkeep\n')
  git(w, 'commit', '-q', '-a', '--amend', '-m', 'b, amended')
  restack()
  const r = wt('sync', w)
  if (r.code === 3) {
    writeFileSync(join(w, 'b.ts'), 'b1 amended\nkeep\n')
    assert.equal(wt('sync', w).code, 0)
  }
  assert.deepEqual(own(w, 'b'), ['b, amended'])
  assert.equal(read(w, 'a.ts'), 'a2\n') // nothing of the PR below came back
  // two of its fixes landed, the second over the first's line: only the third is its own now
  const v = take('origin/b')
  put(v, 'n.ts', '1\n', 'n1')
  put(v, 'n.ts', '2\n', 'n2')
  const two = git(v, 'format-patch', '-2', '--stdout')
  put(v, 'm.ts', 'm\n', 'n3')
  git(elsewhere, 'checkout', '-q', 'b')
  put(elsewhere, 'zz.ts', 'z\n', 'somebody else')
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'am', '-q'], { cwd: elsewhere, input: `${two}\n` })
  git(elsewhere, 'push', '-q', 'origin', 'b')
  assert.equal(wt('submit', v).code, 0)
  assert.deepEqual(await handed(clone), ['b: n3'])
})

test('the branch it is on counts when GitHub has it; a new one is not handed over as the default branch', async () => {
  const { clone, wt, take } = stack('branch')
  git(clone, 'remote', 'set-head', 'origin', 'develop')
  const w = take('origin/develop')
  git(w, 'switch', '-q', '-c', 'feat')
  put(w, 'feat.ts', 'f\n', 'feature')
  assert.match(wt('submit', w).err, /feat isn't on GitHub yet/)
  git(w, 'push', '-q', '-u', 'origin', 'feat')
  put(w, 'feat.ts', 'ff\n', 'after review')
  assert.match(wt('submit', w).out, /submitted for feat: 1 commit/)
  assert.deepEqual(await handed(clone), ['feat: after review'])
  // a name of its own for work on a PR: still that PR's
  const v = take('origin/b')
  git(v, 'switch', '-q', '-c', 'my-name-for-it')
  put(v, 'v.ts', 'v\n', 'on b')
  assert.match(wt('submit', v).out, /submitted for b: 1 commit/)
})

test('names git quotes, and a stopped sync taken away: nothing is stuck, nothing is lost', async () => {
  const { clone, wt, restack, take, elsewhere } = stack('names')
  git(elsewhere, 'checkout', '-q', 'b')
  put(elsewhere, 'caf\u00e9 "x".ts', 'one\n')
  git(elsewhere, 'push', '-q', 'origin', 'b')
  const w = take('origin/b')
  put(w, 'caf\u00e9 "x".ts', 'mine\n', 'fix one')
  put(w, 'two.ts', '2\n', 'fix two')
  writeFileSync(join(w, 'open.ts'), 'open\n')
  put(elsewhere, 'caf\u00e9 "x".ts', 'theirs\n')
  git(elsewhere, 'push', '-q', 'origin', 'b')
  restack()
  assert.equal(wt('sync', w).code, 3)
  // a run ended here: a part of its work is no fix, and all of it is kept when the worktree goes
  assert.deepEqual(await drain(clone, undefined, ['b']), [])
  writeFileSync(join(w, '..', '.leases', '1'), 'free\n')
  assert.equal(wt('shrink', '0', '0').code, 0)
  assert.equal(existsSync(w), false)
  const kept = git(clone, 'for-each-ref', '--format=%(refname)', 'refs/concierge/kept')
  assert.match(git(clone, 'log', '-3', '--format=%s', kept), /not committed yet\nfix two\nfix one/)
  // and settled in the ordinary way, with such a name
  const v = take('origin/b')
  put(v, 'caf\u00e9 "x".ts', 'mine\n', 'fix one')
  git(elsewhere, 'checkout', '-q', 'b')
  put(elsewhere, 'caf\u00e9 "x".ts', 'theirs again\n')
  git(elsewhere, 'push', '-q', 'origin', 'b')
  assert.equal(wt('sync', v).code, 3)
  writeFileSync(join(v, 'caf\u00e9 "x".ts'), 'both\n')
  assert.equal(wt('submit', v).code, 0)
})
