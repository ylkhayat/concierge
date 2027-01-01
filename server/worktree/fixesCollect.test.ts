// A marked fix on its way into the ledger (orchestrator.ts collectFixes): recorded and written first, its mark deleted
// after, here and on another machine. Whatever comes between the two (an answer that never arrives, a restart, a PR
// not known yet) leaves the mark in the clone, to be read again.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { drain, pendingFor, taken } from './fixes.ts'
import { token } from '../machines.ts'
import { collectFixes } from '../runner.ts'
import { config, db, state, type Pr } from '../store.ts'
import { serveWorker } from '../worker.ts'

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref())

const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
  }).trim()
const commit = (cwd: string, f: string, s: string) => {
  writeFileSync(join(cwd, f), s)
  git(cwd, 'add', f)
  git(cwd, 'commit', '-qm', f)
}
/** A clone whose branches are on its origin, each with one fix committed on top and marked. */
function clone(...heads: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'fixes-collect-')),
    work = join(root, 'work')
  git(root, 'init', '-q', '--bare', join(root, 'origin.git'))
  git(root, 'init', '-q', '-b', 'main', work)
  git(work, 'remote', 'add', 'origin', join(root, 'origin.git'))
  commit(work, 'base.txt', 'b\n')
  for (const head of heads) {
    git(work, 'checkout', '-q', '-b', head, 'main')
    git(work, 'push', '-q', 'origin', head)
    commit(work, `${head}.txt`, 'fixed\n')
    git(work, 'update-ref', `refs/concierge/fix/${head}`, 'HEAD')
  }
  git(work, 'fetch', '-q', 'origin')
  return work
}
const marks = (dir: string) => git(dir, 'for-each-ref', '--format=%(refname:lstrip=3)', 'refs/concierge/fix/')
const track = (repo: string, number: number, head: string) =>
  (state.prs[`${repo}#${number}`] = { id: `${repo}#${number}`, repo, number, head, mine: true } as Pr)
const written = (pr: string) =>
  [...db.all()].some(([k, v]) => k.startsWith('fixes/') && (JSON.parse(v) as { pr: string }).pr === pr)

test('a fix is in the ledger and written before its mark goes; a mark no PR is known for stays, and is taken once one is', async () => {
  const work = (config.repos['o/here'] = clone('a', 'later', 'merged'))
  track('o/here', 1, 'a')
  track('o/here', 3, 'merged').closed = true
  await collectFixes('o/here', '', 'test')
  assert.equal(pendingFor(state.fixes, 'o/here#1').length, 1)
  assert.equal(written('o/here#1'), true) // at once, not within the second a save may take
  // a's is in the ledger; merged's PR is closed, so nothing can land it; later's has nowhere to go yet
  assert.equal(marks(work), 'later')
  assert.equal(pendingFor(state.fixes, 'o/here#3').length, 0)
  // the PR on that branch is known now (a sync saw it): its fix is taken, and nothing is taken twice
  track('o/here', 2, 'later')
  await collectFixes('o/here', '', 'test')
  await collectFixes('o/here', '', 'test')
  assert.equal(pendingFor(state.fixes, 'o/here#2').length, 1)
  assert.equal(pendingFor(state.fixes, 'o/here#1').length, 1)
  assert.equal(marks(work), '')
})

test('on another machine: an answer that never arrives loses nothing, and the mark goes only once the fix is written here', async () => {
  const far = clone('a')
  track('o/far', 1, 'a')
  let drop = true,
    writtenFirst: boolean | undefined
  const w = serveWorker({
    port: 0,
    host: '127.0.0.1',
    token,
    start: () => {
      throw new Error('no run is started here')
    },
    status: () => ({ name: 'far', slots: 0, running: 0, freeMb: 0 }),
    busy: async () => false,
    extra: {
      'fixes-out': async (b: { since?: string; heads?: string[] }) => {
        const out = await drain(far, b.since || undefined, b.heads)
        if (!drop) return out
        drop = false
        throw new Error('the answer never arrived')
      },
      'fixes-taken': async (b: { marks: { head: string; sha: string }[] }) => {
        writtenFirst = written('o/far#1')
        await taken(far, b.marks)
      },
    },
  })
  await new Promise((ok) => w.server.on('listening', ok))
  const on = { name: 'far', base: `http://127.0.0.1:${(w.server.address() as AddressInfo).port}` }
  try {
    await collectFixes('o/far', '', 'test', on)
    assert.equal(pendingFor(state.fixes, 'o/far#1').length, 0)
    assert.equal(marks(far), 'a') // read there, never received here: still marked
    await collectFixes('o/far', '', 'test', on)
    assert.equal(pendingFor(state.fixes, 'o/far#1').length, 1)
    assert.equal(writtenFirst, true)
    assert.equal(marks(far), '')
  } finally {
    w.server.close()
  }
})
