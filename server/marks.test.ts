import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { marksDrop, marksOut, takeMarks } from './marks.ts'

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, f: string, s: string) => { writeFileSync(join(cwd, f), s); git(cwd, 'add', f); git(cwd, 'commit', '-qm', f) }

test("a fix marked on another machine comes to this one, and is dropped there", async () => {
  const root = mkdtempSync(join(tmpdir(), 'marks-test-')), origin = join(root, 'origin.git'), seed = join(root, 'seed')
  git(root, 'init', '-q', '--bare', origin)
  git(root, 'init', '-q', '-b', 'a', seed); commit(seed, 'base.txt', 'b\n'); git(seed, 'push', '-q', origin, 'a')
  const there = join(root, 'there'), here = join(root, 'here')
  git(root, 'clone', '-q', origin, there); git(root, 'clone', '-q', origin, here)
  // the worker's run: a fix on a, marked; and a stale mark already in GitHub's history
  commit(there, 'fix.txt', 'f\n'); const fix = git(there, 'rev-parse', 'HEAD')
  git(there, 'update-ref', 'refs/concierge/fix/a', fix)
  git(there, 'update-ref', 'refs/concierge/fix/old', 'origin/a')
  const out = await marksOut(there)
  const { took, drop } = await takeMarks(here, out)
  assert.deepEqual(took, ['refs/concierge/fix/a']) // the old one is spent: dropped, not brought
  assert.throws(() => git(here, 'rev-parse', '--verify', '-q', 'refs/concierge/fix/old'))
  assert.equal(git(here, 'rev-parse', 'refs/concierge/fix/a'), fix)
  assert.equal(git(here, 'show', 'refs/concierge/fix/a:fix.txt'), 'f')
  await marksDrop(there, drop)
  assert.equal(git(there, 'for-each-ref', 'refs/concierge/fix/'), '')
  // a mark here that is further on than the worker's older one stays
  commit(there, 'more.txt', 'm\n'); git(there, 'update-ref', 'refs/concierge/fix/a', fix)
  git(here, 'checkout', '-q', '--detach', fix); commit(here, 'next.txt', 'n\n'); const next = git(here, 'rev-parse', 'HEAD')
  git(here, 'update-ref', 'refs/concierge/fix/a', next)
  const again = await takeMarks(here, await marksOut(there))
  assert.deepEqual(again.took, [])
  assert.equal(git(here, 'rev-parse', 'refs/concierge/fix/a'), next)
})
