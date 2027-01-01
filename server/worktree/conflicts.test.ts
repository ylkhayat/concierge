// A stack put together in memory (conflicts.ts), on real repositories.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { parseMergeTree, rehearse, sideBySide, type Clash } from './conflicts.ts'

const tmp = mkdtempSync(join(tmpdir(), 'rd-rehearse-'))
after(() => rmSync(tmp, { recursive: true, force: true }))
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
const commit = (cwd: string, files: Record<string, string | null>, message: string) => {
  for (const [f, text] of Object.entries(files)) {
    if (text === null) rmSync(join(cwd, f))
    else writeFileSync(join(cwd, f), text)
  }
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', message)
}
/** develop, then p1..pn on one another, each with a file of its own and a line in shared.txt when it is in `shared`. */
function stack(n: number, shared: number[] = []) {
  const dir = mkdtempSync(join(tmp, 'r-'))
  git(dir, 'init', '-q', '-b', 'develop')
  git(dir, 'config', 'user.name', 't')
  git(dir, 'config', 'user.email', 't@t')
  commit(dir, { 'shared.txt': 'start\n' }, 'base')
  for (let i = 1; i <= n; i++) {
    git(dir, 'checkout', '-q', '-b', `p${i}`)
    commit(dir, { [`f${i}.txt`]: `${i}\n`, ...(shared.includes(i) && { 'shared.txt': `p${i}\n` }) }, `change ${i}`)
  }
  const publish = () => {
    for (const b of ['develop', ...Array.from({ length: n }, (_, i) => `p${i + 1}`)])
      git(dir, 'update-ref', `refs/remotes/origin/${b}`, b)
  }
  publish()
  const chain = Array.from({ length: n }, (_, i) => ({
    number: i + 1,
    head: `p${i + 1}`,
    base: i ? `p${i}` : 'develop',
  }))
  /** A commit made on a branch, as GitHub has it. */
  const push = (b: string, files: Record<string, string | null>, message = `more on ${b}`) => {
    git(dir, 'checkout', '-q', b)
    commit(dir, files, message)
    publish()
  }
  /** A waiting fix on a PR: a patch, on no branch. */
  const fix = (b: string, files: Record<string, string>, subject: string) => {
    git(dir, 'checkout', '-q', '--detach', b)
    commit(dir, files, subject)
    return { patch: git(dir, 'format-patch', '-1', '--stdout', '--binary') + '\n', subjects: [subject] }
  }
  return { dir, chain, push, fix }
}
const said = (c: Clash[]) => c.map((x) => `#${x.number} ${x.subject}: ${x.files.join(', ')}`)

test('a stack whose parts fit, and one where nothing moved', async () => {
  const s = stack(3, [2])
  assert.deepEqual(await rehearse(s.dir, s.chain), [])
  s.push('p1', { 'f1.txt': 'again\n' })
  const before = git(s.dir, 'for-each-ref'),
    status = git(s.dir, 'status', '--porcelain')
  assert.deepEqual(await rehearse(s.dir, s.chain), [])
  assert.equal(git(s.dir, 'for-each-ref'), before) // looked at, never changed
  assert.equal(git(s.dir, 'status', '--porcelain'), status)
})

test('every conflict is named once, at the lowest PR where it starts, also past the first', async () => {
  const s = stack(5, [3, 4])
  s.push('p1', { 'shared.txt': 'p1 says\n', 'f5.txt': 'p1 had it first\n' })
  const c = await rehearse(s.dir, s.chain)
  // p4 changes the same line on top of p3's: once p3 is settled it fits, so it isn't named
  assert.deepEqual(said(c), ['#3 change 3: shared.txt', '#5 change 5: f5.txt'])
  // each can be met again: the commit, on what it met
  git(s.dir, 'checkout', '-q', '-f', '--detach', c[1].onto)
  assert.throws(() => git(s.dir, 'cherry-pick', c[1].sha!))
  assert.equal(git(s.dir, 'diff', '--name-only', '--diff-filter=U'), 'f5.txt')
})

test('waiting fixes are in their places: one that makes a PR above conflict, and one that no longer applies', async () => {
  const s = stack(3, [3])
  const low = s.fix('p1', { 'shared.txt': 'the fix\n' }, 'fix the start')
  const late = s.fix('p2', { 'f2.txt': 'fixed\n' }, 'fix two')
  assert.deepEqual(said(await rehearse(s.dir, s.chain, { fixes: [[low], [late], []] })), ['#3 change 3: shared.txt'])
  s.push('p2', { 'f2.txt': 'rewritten\n' })
  assert.deepEqual(said(await rehearse(s.dir, s.chain, { fixes: [[], [late], []] })), ['#2 fix two: f2.txt'])
})

test('the newest base counts only when it is asked for; a deleted file is a conflict too', async () => {
  const s = stack(2, [2])
  s.push('develop', { 'shared.txt': null })
  assert.deepEqual(await rehearse(s.dir, s.chain), [])
  assert.deepEqual(said(await rehearse(s.dir, s.chain, { trunk: true })), ['#2 change 2: shared.txt'])
})

test("an old copy of the PR below's commit is not this PR's own", async () => {
  const s = stack(2)
  // p1 rebased onto a newer develop: the same change, another commit
  s.push('develop', { 'other.txt': 'x\n' })
  git(s.dir, 'checkout', '-q', 'p1')
  git(s.dir, 'rebase', '-q', 'develop')
  s.push('p1', { 'f1.txt': 'changed since\n' })
  assert.deepEqual(await rehearse(s.dir, s.chain), [])
})

test('twenty PRs in one look', async () => {
  const s = stack(20, [7])
  s.push('p1', { 'shared.txt': 'p1\n' })
  const t = performance.now()
  assert.deepEqual(said(await rehearse(s.dir, s.chain)), ['#7 change 7: shared.txt'])
  console.log(`rehearsed 20 PRs in ${Math.round(performance.now() - t)} ms`)
})

test('side by side: rows that share no file, each from the lowest PR up', () => {
  const c = (number: number, ...files: string[]): Clash => ({ number, subject: '', files, onto: '' })
  const rows = sideBySide([c(1, 'a'), c(2, 'b'), c(3, 'c'), c(4, 'a', 'c'), c(5, 'd')])
  assert.deepEqual(
    rows.map((r) => r.map((x) => x.number)),
    [[1, 3, 4], [2], [5]],
  )
})

test('what merge-tree prints', () => {
  const t = 'a'.repeat(40),
    b = 'b'.repeat(40)
  assert.deepEqual(parseMergeTree(`${t}\0`), { tree: t, files: new Map() })
  const out = [t, `100644 ${t} 1\ta b.ts`, `100644 ${b} 2\ta b.ts`, `100755 ${t} 3\ta b.ts`, '', 'words', ''].join('\0')
  assert.deepEqual([...parseMergeTree(out).files], [['a b.ts', { mode: '100755', 1: t, 2: b, 3: t }]])
})
