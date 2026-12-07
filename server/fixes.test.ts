import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyFixes, drain, harvest, pendingFor, record, repair, shortHunks, type Fix } from './fixes.ts'

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim()
const commit = (cwd: string, f: string, s: string, msg = f) => { writeFileSync(join(cwd, f), s); git(cwd, 'add', f); git(cwd, 'commit', '-qm', msg) }
const gitP = (cwd: string) => async (args: string[], at = cwd) => git(at, ...args)

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'fixes-test-')), origin = join(root, 'origin.git'), work = join(root, 'work')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'init', '-q', '-b', 'a', work); git(work, 'remote', 'add', 'origin', origin)
  commit(work, 'base.txt', 'b\n'); git(work, 'push', '-q', 'origin', 'a')
  git(work, 'fetch', '-q', 'origin')
  return { root, origin, work }
}

test('a mark becomes a pending fix, as patch text, and its ref is gone', async () => {
  const { work } = setup()
  commit(work, 'fix.txt', 'f\n'); git(work, 'update-ref', 'refs/concierge/fix/a', 'HEAD')
  const [d] = await drain(work)
  assert.equal(d.head, 'a')
  assert.ok('patch' in d.got && d.got.patch.includes('fix.txt'))
  assert.equal(git(work, 'for-each-ref', 'refs/concierge/fix/'), '')
  const ledger: Record<string, Fix> = {}
  const f = record(ledger, 'o/r#1', 'a', d.got)
  assert.equal(typeof f, 'object')
  assert.equal(pendingFor(ledger, 'o/r#1').length, 1)
  // the same commits again (an old worktree marking again): held once
  assert.equal(record(ledger, 'o/r#1', 'a', d.got), 'same')
  // and once a Publish left it out, the same commits marked again stay out: no new pending fix to try (and hand back) again
  Object.assign(f as Fix, { state: 'failed' })
  assert.equal(record(ledger, 'o/r#1', 'a', d.got), 'same')
  assert.equal(pendingFor(ledger, 'o/r#1').length, 0)
})

test('a mark whose change is already on the PR is spent, by content (a rebased copy has other ids)', async () => {
  const { work } = setup()
  commit(work, 'fix.txt', 'f\n', 'fix it'); const old = git(work, 'rev-parse', 'HEAD')
  // the PR got the same change as another commit (a land rebased it): same content, new id
  git(work, 'reset', '-q', '--hard', 'origin/a'); commit(work, 'other.txt', 'o\n'); commit(work, 'fix.txt', 'f\n', 'fix it'); git(work, 'push', '-q', 'origin', 'HEAD:a')
  assert.deepEqual(await harvest(work, 'a', old), { spent: true })
})

test('a cherry-picked fix (same author, date and subject as a commit already there) is a fix, not an old copy', async () => {
  const { work } = setup()
  commit(work, 'gates.txt', 'one\n', 'test: cover gates'); git(work, 'push', '-q', 'origin', 'HEAD:a')
  const landed = git(work, 'rev-parse', 'HEAD')
  // a new change on top that reuses that commit's author, date and subject (what a cherry-pick keeps)
  writeFileSync(join(work, 'gates.txt'), 'one\ntwo\n'); git(work, 'add', 'gates.txt')
  git(work, 'commit', '-q', '-C', landed)
  const h = await harvest(work, 'a', git(work, 'rev-parse', 'HEAD'))
  assert.ok('patch' in h, JSON.stringify(h))
})

test('applying fixes lands new ones, drops ones already there, and leaves the rest to the conflict step', async () => {
  const { work } = setup()
  commit(work, 'fix.txt', 'f\n'); const fixSha = git(work, 'rev-parse', 'HEAD')
  const h = await harvest(work, 'a', fixSha)
  const ledger: Record<string, Fix> = {}
  const f = record(ledger, 'o/r#1', 'a', h) as Fix
  git(work, 'checkout', '-q', '--detach', 'origin/a')
  const r1 = await applyFixes(gitP(work), work, [f], async () => { throw new Error('no conflict expected') })
  assert.deepEqual(r1.map((x) => x.state), ['landed'])
  assert.equal(git(work, 'show', 'HEAD:fix.txt'), 'f')
  // the same fix again on top of itself: spent, nothing changes
  const head = git(work, 'rev-parse', 'HEAD')
  const r2 = await applyFixes(gitP(work), work, [f], async () => { throw new Error('no conflict expected') })
  assert.deepEqual(r2.map((x) => x.state), ['spent'])
  assert.equal(git(work, 'rev-parse', 'HEAD'), head)
})

test("a fix marked on the PR's head from before a restack is only the agent's commits, not the PR's old copies", async () => {
  const { work } = setup()
  git(work, 'checkout', '-q', '-b', 'b'); commit(work, 'own.txt', 'b own\n', 'feat: the PR itself'); git(work, 'push', '-q', 'origin', 'HEAD:b'); git(work, 'fetch', '-q', 'origin')
  // the agent: a worktree from origin/b as it was, one fix on top
  git(work, 'checkout', '-q', '--detach', 'origin/b'); commit(work, 'fix.txt', 'fix\n', 'fix: the review'); const mark = git(work, 'rev-parse', 'HEAD')
  // meanwhile the stack was restacked: a moved under b, b's own commit copied onto it
  git(work, 'checkout', '-q', 'a'); commit(work, 'moved.txt', 'm\n', 'chore: a moved'); git(work, 'push', '-q', 'origin', 'HEAD:a')
  git(work, 'checkout', '-q', 'b'); git(work, 'rebase', '-q', 'a'); commit(work, 'own.txt', 'b own, reworked\n', 'feat: rework'); git(work, 'push', '-q', '-f', 'origin', 'HEAD:b'); git(work, 'fetch', '-q', 'origin') // and the PR's own code changed since
  const h = await harvest(work, 'b', mark)
  assert.ok('subjects' in h, JSON.stringify(h))
  assert.deepEqual(h.subjects, ['fix: the review']) // not "feat: the PR itself"
})

test('a fix whose last context line is blank keeps it, lands, and a cut one is repaired from its commits', async () => {
  const { work } = setup()
  commit(work, 'f.txt', 'a\nb\nc\n \nd\n \n'); git(work, 'push', '-q', 'origin', 'a'); git(work, 'fetch', '-q', 'origin')
  commit(work, 'f.txt', 'a\nb\nc\n \nX\n \n', 'fix'); const sha = git(work, 'rev-parse', 'HEAD')
  const h = await harvest(work, 'a', sha)
  assert.ok('patch' in h && !shortHunks(h.patch) && h.patch.endsWith('\n'))
  const { applyInMemory } = await import('./land.ts')
  assert.equal((await applyInMemory(work, git(work, 'rev-parse', 'origin/a'), { patch: (h as { patch: string }).patch })).state, 'landed')
  const cut = { ...(h as object), patch: (h as { patch: string }).patch.trim(), state: 'failed' } as Fix
  assert.ok(shortHunks(cut.patch))
  assert.equal(await repair(work, cut), true)
  assert.equal(cut.state, 'pending')
})
