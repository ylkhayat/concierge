import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { harvest, record, type Fix } from './fixes.ts'
import { applyInMemory, canReplay, landInMemory } from './land.ts'
import { state } from './store.ts'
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
  return record({}, pr, head, await harvest(work, head, git(wt, 'rev-parse', 'HEAD'))) as Fix
}

test(
  'a fix on PR 2 of 3 lands without a checkout: 2 gets it, 3 restacks onto it, 1 and the base stay',
  { skip: !(await canReplay()) && 'git < 2.44' },
  async () => {
    const { root, work } = setup()
    const fix = await fixOn(work, root, 'b', 'fb.txt', 'fix b\n', 'r#2')
    const a0 = git(work, 'rev-parse', 'origin/a'),
      said: string[] = []
    const r = await landInMemory(work, chain, [[], [fix], []], (s) => said.push(s))
    git(work, 'fetch', '-q', 'origin')
    assert.deepEqual(
      r.outcomes.map((o) => o.state),
      ['landed'],
    )
    assert.equal(git(work, 'rev-parse', 'origin/a'), a0)
    assert.equal(git(work, 'show', 'origin/b:fb.txt'), 'fix b')
    assert.equal(git(work, 'log', '-1', '--format=%s', 'origin/b'), 'fix: fb.txt') // the agent's commit, its message kept
    assert.equal(git(work, 'rev-parse', 'origin/c~1'), git(work, 'rev-parse', 'origin/b')) // c: only its own commit, on the new b
    assert.throws(() => git(work, 'show', 'origin/c:d.txt')) // develop's new commit wasn't pulled in
    assert.ok(
      said.some((s) => s.startsWith('Pushed 2 branch(es)')),
      said.join('\n'),
    )
    assert.equal(git(work, 'branch', '--list', 'concierge-land/*'), '') // its scratch branches are gone
  },
)

test(
  'a fix that conflicts is left out; the rest lands and pushes',
  { skip: !(await canReplay()) && 'git < 2.44' },
  async () => {
    const { root, work } = setup()
    const bad = await fixOn(work, root, 'b', 'b.txt', 'agent wrote this\n', 'r#2')
    // the PR moved on under the fix, on the same line
    git(work, 'checkout', '-q', '-B', 'b2', 'origin/b')
    commit(work, 'b.txt', 'reviewer asked for this\n')
    git(work, 'push', '-q', 'origin', 'HEAD:b')
    git(work, 'checkout', '-q', 'develop')
    const good = await fixOn(work, root, 'a', 'fa.txt', 'fix a\n', 'r#1')
    const r = await landInMemory(work, chain, [[good], [bad], []], () => {})
    git(work, 'fetch', '-q', 'origin')
    assert.deepEqual(
      r.outcomes.map((o) => o.state),
      ['landed', 'failed'],
    )
    assert.match(r.outcomes[1].why ?? '', /doesn't apply/)
    assert.equal(git(work, 'show', 'origin/a:fa.txt'), 'fix a')
    assert.equal(git(work, 'show', 'origin/b:b.txt'), 'reviewer asked for this') // untouched by the bad fix
    assert.equal(git(work, 'show', 'origin/c:fa.txt'), 'fix a') // c restacked over both
  },
)

test(
  'a PR that conflicts when restacked stays on the old one below, and the fixes above it still land',
  { skip: !(await canReplay()) && 'git < 2.44' },
  async () => {
    const { root, work } = setup()
    const fix = await fixOn(work, root, 'a', 'b.txt', 'a writes b.txt first\n', 'r#1') // b adds b.txt too
    const top = await fixOn(work, root, 'c', 'fc.txt', 'fix c\n', 'r#3')
    const b0 = git(work, 'rev-parse', 'origin/b'),
      c0 = git(work, 'rev-parse', 'origin/c')
    const r = await landInMemory(work, chain, [[fix], [], [top]], () => {})
    git(work, 'fetch', '-q', 'origin')
    assert.match(r.stuck?.why ?? '', /^#2 conflicts with #1/)
    assert.equal(git(work, 'show', 'origin/a:b.txt'), 'a writes b.txt first') // a landed
    assert.equal(git(work, 'rev-parse', 'origin/b'), b0) // b where it was
    assert.equal(git(work, 'rev-parse', 'origin/c~1'), c0) // c: its fix on top, still on b
    assert.equal(git(work, 'show', 'origin/c:fc.txt'), 'fix c')
  },
)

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
  const r = await landInMemory(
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
