import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { predictConflict, predictStack } from './conflicts.ts'

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'conflicts-'))
  const g = (...a: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], {
      cwd: dir,
      stdio: 'pipe',
    })
  g('init', '-q', '-b', 'main')
  const put = (f: string, text: string) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  const commit = (branch: string, files: Record<string, string | null>, from?: string) => {
    if (from) g('checkout', '-q', from)
    if (branch !== from) g('checkout', '-q', '-B', branch)
    for (const [f, t] of Object.entries(files)) t === null ? g('rm', '-q', f) : (put(f, t), g('add', f))
    g('commit', '-q', '-m', branch)
  }
  put('a.txt', 'one\ntwo\nthree\n')
  put('b.txt', 'b\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  return { dir, commit, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('clean merge', async () => {
  const r = repo()
  r.commit('x', { 'x.txt': 'x' }, 'main')
  r.commit('y', { 'y.txt': 'y' }, 'main')
  assert.deepEqual(await predictConflict(r.dir, 'x', 'y'), { clean: true })
  r.done()
})

test('content conflict names the file and touches no checkout', async () => {
  const r = repo()
  r.commit('x', { 'a.txt': 'one\nX\nthree\n' }, 'main')
  r.commit('y', { 'a.txt': 'one\nY\nthree\n' }, 'main')
  assert.deepEqual(await predictConflict(r.dir, 'x', 'y'), { clean: false, files: ['a.txt'] })
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: r.dir }).toString(), '')
  r.done()
})

test('add/add', async () => {
  const r = repo()
  r.commit('x', { 'new/n.txt': 'x\n' }, 'main')
  r.commit('y', { 'new/n.txt': 'y\n' }, 'main')
  assert.deepEqual(await predictConflict(r.dir, 'x', 'y'), { clean: false, files: ['new/n.txt'] })
  r.done()
})

test('delete/modify', async () => {
  const r = repo()
  r.commit('x', { 'b.txt': null }, 'main')
  r.commit('y', { 'b.txt': 'changed\n' }, 'main')
  assert.deepEqual(await predictConflict(r.dir, 'x', 'y'), { clean: false, files: ['b.txt'] })
  r.done()
})

test('an unknown ref is an error, not a conflict', async () => {
  const r = repo()
  const p = await predictConflict(r.dir, 'main', 'nope')
  assert.ok('error' in p)
  r.done()
})

test('a stack where only the second PR conflicts with the base', async () => {
  const r = repo()
  r.commit('pr1', { 'x.txt': 'x\n' }, 'main')
  r.commit('pr2', { 'a.txt': 'one\nPR2\nthree\n' }, 'pr1')
  r.commit('main', { 'a.txt': 'one\nMAIN\nthree\n' }, 'main')
  const s = await predictStack(r.dir, 'main', ['pr1', 'pr2'])
  assert.deepEqual(s.base, [{ a: 'pr2', b: 'main', files: ['a.txt'] }])
  assert.deepEqual(s.siblings, []) // pr2 contains pr1: not compared
  assert.deepEqual(s.errors, [])
  r.done()
})

test('siblings that touch the same file', async () => {
  const r = repo()
  r.commit('s1', { 'a.txt': 'one\nS1\nthree\n' }, 'main')
  r.commit('s2', { 'a.txt': 'one\nS2\nthree\n' }, 'main')
  const s = await predictStack(r.dir, 'main', ['s1', 's2'])
  assert.deepEqual(s.base, [])
  assert.deepEqual(s.siblings, [{ a: 's1', b: 's2', files: ['a.txt'] }])
  r.done()
})

test('unrelated siblings', async () => {
  const r = repo()
  r.commit('s1', { 'p.txt': 'p\n' }, 'main')
  r.commit('s2', { 'q.txt': 'q\n' }, 'main')
  assert.deepEqual(await predictStack(r.dir, 'main', ['s1', 's2']), { base: [], siblings: [], errors: [] })
  r.done()
})
