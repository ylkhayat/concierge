import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verdict } from './worktrees.ts'

test('worktree cleanup never takes work, and takes what is idle', () => {
  const w = { path: '/x', gone: false, dirty: 0, unpushed: 0, touchedAgo: 3600_000, crit: false }
  const v = (o: object) => {
    const r = verdict({ ...w, ...o })
    return `${r.remove ? 'remove' : 'keep'}: ${r.why}`
  }
  assert.equal(v({}), 'remove: clean, pushed and idle')
  assert.equal(v({ gone: true, dirty: 3 }), 'remove: its folder is already gone')
  assert.equal(v({ dirty: 1 }), 'keep: 1 uncommitted change')
  assert.equal(v({ unpushed: 2 }), 'keep: 2 commits not on GitHub')
  assert.equal(v({ touchedAgo: 60_000 }), 'keep: in use in the last 15 minutes')
  assert.equal(v({ crit: true }), 'keep: crit is running in it')
  assert.equal(v({ openReviewOf: 4243 }), 'keep: the crit review of open PR #4243')
  assert.equal(v({ own: { base: true, prOpen: false } }), 'keep: the codebase map')
  assert.equal(v({ own: { base: false, prOpen: true } }), 'keep: Explain for an open PR')
  assert.equal(v({ own: { base: false, prOpen: false } }), 'remove: clean, pushed and idle')
  // an agent's leftover nobody touched for two hours goes, its work kept in a ref first; never one in use, crit's, or the map
  const day = 25 * 3600_000
  assert.equal(
    v({ dirty: 1, touchedAgo: day }),
    'remove: idle for two hours: its changes are kept under refs/concierge/kept/',
  )
  assert.equal(verdict({ ...w, unpushed: 162, touchedAgo: day }).keep, true)
  assert.equal(verdict({ ...w, unpushed: 2, touchedAgo: day, crit: true }).remove, false)
  assert.equal(v({ dirty: 1, touchedAgo: day, own: { base: true, prOpen: false } }), 'keep: the codebase map')
  // Remove by force: work left in it (kept in a ref) or an open PR's Explain copy, never one in use, crit's or the map
  assert.equal(verdict({ ...w, unpushed: 1 }).forceable, true)
  assert.equal(verdict({ ...w, own: { base: false, prOpen: true } }).forceable, true)
  assert.ok(!verdict({ ...w, dirty: 1, touchedAgo: 60_000 }).forceable)
  assert.ok(!verdict({ ...w, dirty: 1, crit: true }).forceable)
  assert.ok(!verdict({ ...w, own: { base: true, prOpen: false } }).forceable)
})

test("a PR's own worktrees: its Explain copy, its review folder, and its branch, nothing else", async () => {
  const { belongsTo } = await import('./worktrees.ts')
  const { config } = await import('./store.ts')
  config.repos['o/r'] = '/code/r'
  config.agent.worktree = '{repoPath}/.claude/worktrees/review-pr-{number}'
  const pr = { id: 'o/r#7', repo: 'o/r', number: 7, head: 'fix-7' }
  const { WT_DIR } = await import('./config.ts')
  const own = `${WT_DIR}/o-r-7`
  assert.ok(belongsTo({ repo: 'o/r', path: own }, pr))
  assert.ok(belongsTo({ repo: 'o/r', path: '/code/r/.claude/worktrees/review-pr-7' }, pr))
  assert.ok(belongsTo({ repo: 'o/r', path: '/anywhere', branch: 'fix-7' }, pr))
  assert.ok(!belongsTo({ repo: 'o/r', path: '/code/r/.claude/worktrees/review-pr-8' }, pr))
  assert.ok(!belongsTo({ repo: 'o/other', path: '/anywhere', branch: 'fix-7' }, pr))
})

test('a squash-merged or rebased branch counts as landed; one with work main lacks does not', async () => {
  const { landed } = await import('./worktrees.ts')
  const { execFileSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(`${tmpdir()}/wt-`),
    g = (...a: string[]) =>
      execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' }).toString()
  g('init', '-q', '-b', 'main')
  writeFileSync(`${dir}/a`, '1\n')
  g('add', '.')
  g('commit', '-qm', 'base')
  g('checkout', '-qb', 'feat')
  writeFileSync(`${dir}/b`, 'x\n')
  g('add', '.')
  g('commit', '-qm', 'feat')
  // main gets the same change squashed, plus more; origin/main points at it
  g('checkout', '-q', 'main')
  writeFileSync(`${dir}/b`, 'x\n')
  writeFileSync(`${dir}/c`, 'y\n')
  g('add', '.')
  g('commit', '-qm', 'squash')
  g('update-ref', 'refs/remotes/origin/main', 'main')
  g('checkout', '-q', 'feat')
  assert.equal(await landed(dir), true)
  writeFileSync(`${dir}/d`, 'new\n')
  g('add', '.')
  g('commit', '-qm', 'more')
  assert.equal(await landed(dir), false)
})

test("a closed PR's worktree is found by its branch or its folder's name", async () => {
  const { closedPrOf } = await import('./worktrees.ts')
  const { state } = await import('./store.ts')
  state.prs['o/r#5596'] = { id: 'o/r#5596', repo: 'o/r', number: 5596, head: 'fix-x', closed: true } as never
  state.prs['o/r#5600'] = { id: 'o/r#5600', repo: 'o/r', number: 5600, head: 'open-y' } as never
  assert.equal(closedPrOf('o/r', '/h/.local/state/revise/wt-5596'), 5596)
  assert.equal(closedPrOf('o/r', '/h/.local/state/revise/5596/wt'), 5596)
  assert.equal(closedPrOf('o/r', '/h/.local/state/review-deck/worktrees/o-r-5596'), 5596)
  assert.equal(closedPrOf('o/r', '/anywhere', 'fix-x'), 5596)
  assert.equal(closedPrOf('o/r', '/h/.local/state/revise/wt-5600'), undefined) // still open
  assert.equal(closedPrOf('o/other', '/h/.local/state/revise/wt-5596'), undefined)
})
