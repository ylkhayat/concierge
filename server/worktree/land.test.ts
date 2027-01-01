import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { harvest, record, type Fix } from './fixes.ts'
import { applyInMemory, landFixes } from './land.ts'
import { state } from '../store.ts'
// these pushes are a person's Publish (to local bare repos): the switch on lets them out; off is server/publish.test.ts
;(state.settings as { publish?: boolean }).publish = true

const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
  }).trim()
const commit = (cwd: string, f: string, s: string, msg = f) => {
  writeFileSync(join(cwd, f), s)
  git(cwd, 'add', f)
  git(cwd, 'commit', '-qm', msg)
}

/** develop ← a ← b ← c on origin, develop moved on after */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'land-test-')),
    origin = join(root, 'origin.git'),
    work = join(root, 'work')
  git(root, 'init', '-q', '--bare', '-b', 'develop', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'develop')
  commit(work, 'base.txt', 'base\n')
  git(work, 'push', '-q', 'origin', 'develop')
  for (const [b, f] of [
    ['a', 'a.txt'],
    ['b', 'b.txt'],
    ['c', 'c.txt'],
  ]) {
    git(work, 'checkout', '-q', '-b', b)
    commit(work, f, `${b}\n`)
    git(work, 'push', '-q', 'origin', b)
  }
  git(work, 'checkout', '-q', 'develop')
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  git(work, 'fetch', '-q', 'origin')
  return { root, work }
}
const chain = [
  { number: 1, head: 'a' },
  { number: 2, head: 'b' },
  { number: 3, head: 'c' },
]
// an agent's fix on a branch, taken into a ledger
async function fixOn(work: string, root: string, head: string, file: string, body: string, pr: string) {
  const wt = join(root, `agent-${head}-${file}`)
  git(work, 'worktree', 'add', '-q', '--detach', wt, `origin/${head}`)
  commit(wt, file, body, `fix: ${file}`)
  return record({}, pr, head, await harvest(work, head, git(wt, 'rev-parse', 'HEAD'))) as Fix & { patch: string }
}

test("a fix on PR 2 of 3 lands without a checkout: only 2 moves, under a lease; what sits above is gh stack's to restack", async () => {
  const { root, work } = setup()
  const fix = await fixOn(work, root, 'b', 'fb.txt', 'fix b\n', 'r#2')
  const a0 = git(work, 'rev-parse', 'origin/a'),
    c0 = git(work, 'rev-parse', 'origin/c'),
    said: string[] = []
  const r = await landFixes(work, chain, [[], [fix], []], (s) => said.push(s))
  git(work, 'fetch', '-q', 'origin')
  assert.deepEqual(
    r.outcomes.map((o) => o.state),
    ['landed'],
  )
  assert.equal(git(work, 'rev-parse', 'origin/a'), a0)
  assert.equal(git(work, 'show', 'origin/b:fb.txt'), 'fix b')
  assert.equal(git(work, 'log', '-1', '--format=%s', 'origin/b'), 'fix: fb.txt') // the agent's commit, its message kept
  assert.equal(git(work, 'rev-parse', 'origin/c'), c0) // c waits for the cascade
  assert.deepEqual(
    r.moved.map((m) => m.p.number),
    [2],
  )
  assert.ok(
    said.some((s) => s.startsWith('Pushed 1 branch(es)')),
    said.join('\n'),
  )
})

test('a push over a branch someone else moved meanwhile is refused: the lease is the sha the fix was built on', async () => {
  const { root, work } = setup()
  const fix = await fixOn(work, root, 'b', 'fb.txt', 'fix b\n', 'r#2')
  // between the fetch inside the land and its push, someone pushes b: simulated by a hook-free second clone pushing first
  const other = join(root, 'other')
  git(root, 'clone', '-q', join(root, 'origin.git'), other)
  git(other, 'checkout', '-q', 'b')
  commit(other, 'theirs.txt', 'theirs\n')
  const theirs = git(other, 'rev-parse', 'HEAD')
  const racing = (s: string) => {
    if (s.startsWith('Applied')) git(other, 'push', '-q', 'origin', 'b') // after the build, before the push
  }
  await assert.rejects(landFixes(work, chain, [[], [fix], []], racing), /push failed/)
  assert.equal(git(work, 'ls-remote', 'origin', 'refs/heads/b').split('\t')[0], theirs)
})

test('a fix that conflicts is left out; the rest lands and pushes', async () => {
  const { root, work } = setup()
  const bad = await fixOn(work, root, 'b', 'b.txt', 'agent wrote this\n', 'r#2')
  // the PR moved on under the fix, on the same line
  git(work, 'checkout', '-q', '-B', 'b2', 'origin/b')
  commit(work, 'b.txt', 'reviewer asked for this\n')
  git(work, 'push', '-q', 'origin', 'HEAD:b')
  git(work, 'checkout', '-q', 'develop')
  const good = await fixOn(work, root, 'a', 'fa.txt', 'fix a\n', 'r#1')
  const r = await landFixes(work, chain, [[good], [bad], []], () => {})
  git(work, 'fetch', '-q', 'origin')
  assert.deepEqual(
    r.outcomes.map((o) => o.state),
    ['landed', 'failed'],
  )
  assert.match(r.outcomes[1].why ?? '', /doesn't apply/)
  assert.equal(git(work, 'show', 'origin/a:fa.txt'), 'fix a')
  assert.equal(git(work, 'show', 'origin/b:b.txt'), 'reviewer asked for this') // untouched by the bad fix
})

test('a fix whose change a restack already carried over is spent, though it no longer applies', async () => {
  const { root, work } = setup()
  const fix = await fixOn(work, root, 'a', 'x.txt', 'one\ntwo\n', 'r#1')
  // the PR got the same change, then more on the next line: the patch no longer applies, undoing it would
  git(work, 'checkout', '-q', '-B', 'a2', 'origin/a')
  commit(work, 'x.txt', 'one\ntwo\n')
  commit(work, 'y.txt', 'y\n')
  git(work, 'push', '-q', 'origin', 'HEAD:a')
  git(work, 'checkout', '-q', 'develop')
  const head = git(work, 'rev-parse', 'origin/a')
  const r = await applyInMemory(work, head, fix)
  assert.deepEqual([r.state, r.sha], ['spent', head])
})

test('a fix already on the PR is spent, nothing committed', async () => {
  const { root, work } = setup()
  const fix = await fixOn(work, root, 'a', 'fa.txt', 'fix a\n', 'r#1')
  const once = await applyInMemory(work, git(work, 'rev-parse', 'origin/a'), fix)
  assert.equal(once.state, 'landed')
  assert.equal((await applyInMemory(work, once.sha, fix)).state, 'spent')
})

test('a stack rebased here and held is what Publish pushes: each PR from its rebased commit, over the head GitHub has', async () => {
  const { work } = setup()
  const from = ['a', 'b', 'c'].map((b) => git(work, 'rev-parse', `origin/${b}`))
  // the rebase made here, never pushed: the three branches onto develop's new commit
  git(work, 'checkout', '-q', 'c')
  git(work, 'rebase', '-q', '--update-refs', 'origin/develop')
  const to = ['a', 'b', 'c'].map((b) => git(work, 'rev-parse', b))
  assert.equal(git(work, 'rev-parse', 'origin/c'), from[2]) // GitHub still has the old one
  const r = await landFixes(
    work,
    chain.map((p, i) => ({ ...p, at: { from: from[i], to: to[i] } })),
    [[], [], []],
    () => {},
  )
  assert.equal(r.moved.length, 3)
  git(work, 'fetch', '-q', 'origin')
  assert.deepEqual(
    ['a', 'b', 'c'].map((b) => git(work, 'rev-parse', `origin/${b}`)),
    to,
  )
  assert.equal(git(work, 'show', 'origin/c:d.txt'), 'd') // develop's new commit is in
})
