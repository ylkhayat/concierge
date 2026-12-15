import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { alignChain, interruptedRuns, rebaseChain, reviewed, stackLink } from './actions.ts'
import { Classed } from './errors.ts'
import { onceIn } from './effects.ts'
import { applyFixes, harvest, record, type Fix } from './fixes.ts'
import { state } from './store.ts'
// these pushes are a person's Publish (to local bare repos): the switch on lets them out; off is server/publish.test.ts
;(state.settings as { publish?: boolean }).publish = true

const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, file: string, body: string) => {
  writeFileSync(join(cwd, file), body)
  git(cwd, 'add', '.')
  git(cwd, 'commit', '-qm', file)
}

/** origin with develop ← a ← b, then develop moves on. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'rd-rebase-'))
  const origin = join(root, 'origin.git'),
    work = join(root, 'work')
  git(root, 'init', '-q', '--bare', '-b', 'develop', origin)
  git(root, 'clone', '-q', origin, work)
  git(work, 'checkout', '-q', '-b', 'develop')
  commit(work, 'base.txt', 'base\n')
  git(work, 'push', '-q', 'origin', 'develop')
  git(work, 'checkout', '-q', '-b', 'a')
  commit(work, 'a.txt', 'a\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', '-b', 'b')
  commit(work, 'b.txt', 'b\n')
  git(work, 'push', '-q', 'origin', 'b')
  git(work, 'checkout', '-q', 'develop')
  return { root, work }
}
const chain = [
  { number: 1, base: 'develop', head: 'a' },
  { number: 2, base: 'a', head: 'b' },
]

test('smart rebase cascades a stack onto the moved base and pushes each branch once', async () => {
  const { root, work } = setup()
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  const out = await rebaseChain(work, join(root, 'wt'), chain, () => {
    throw new Error('no conflict expected')
  })
  assert.match(out, /^rebased and pushed #1 \(was [0-9a-f]{9}\), #2 \(was [0-9a-f]{9}\)$/) // where each was, to go back
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'merge-base', 'origin/a', 'origin/develop'), git(work, 'rev-parse', 'origin/develop'))
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a')) // b keeps only its own commit, on the new a
  // your own copies of the branches follow, so your checkout and GitHub agree
  assert.equal(git(work, 'rev-parse', 'a'), git(work, 'rev-parse', 'origin/a'))
  assert.equal(git(work, 'rev-parse', 'b'), git(work, 'rev-parse', 'origin/b'))
  assert.equal(await rebaseChain(work, join(root, 'wt'), chain, async () => {}), 'already up to date')
})

test('a tree straightens into one line: the PR beside it moves on top, the bottom stays even when its base moved', async () => {
  const { root, work } = setup() // develop ← a ← b
  git(work, 'checkout', '-q', '-b', 'c', 'origin/a')
  commit(work, 'c.txt', 'c\n')
  git(work, 'push', '-q', 'origin', 'c') // c beside b, on a
  git(work, 'checkout', '-q', '-b', 'e')
  commit(work, 'e.txt', 'e\n')
  git(work, 'push', '-q', 'origin', 'e') // e on c
  git(work, 'checkout', '-q', 'develop')
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  const aWas = git(work, 'rev-parse', 'origin/a'),
    bWas = git(work, 'rev-parse', 'origin/b')
  const line = [...chain, { number: 3, base: 'a', head: 'c' }, { number: 4, base: 'c', head: 'e' }]
  await rebaseChain(
    work,
    join(root, 'wt'),
    line,
    () => {
      throw new Error('no conflict expected')
    },
    () => {},
    () => {},
    true,
  )
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'rev-parse', 'origin/a'), aWas) // the bottom stays: develop moving on isn't this
  assert.equal(git(work, 'rev-parse', 'origin/b'), bWas)
  assert.equal(git(work, 'rev-parse', 'origin/c~1'), bWas) // c now on b, with only its own commit
  assert.equal(git(work, 'rev-parse', 'origin/e~1'), git(work, 'rev-parse', 'origin/c'))
  assert.equal(git(work, 'log', '--format=%s', 'origin/a..origin/e').split('\n').length, 3) // b, c, e: nothing twice
})

test('a conflict goes to the resolver, and the resolved result is pushed', async () => {
  const { root, work } = setup()
  commit(work, 'a.txt', 'develop wrote this\n')
  git(work, 'push', '-q', 'origin', 'develop')
  const wt = join(root, 'wt')
  const hit: number[] = []
  await rebaseChain(work, wt, chain.slice(0, 1), async (n) => {
    hit.push(n)
    writeFileSync(join(wt, 'a.txt'), 'both\n')
    git(wt, 'add', 'a.txt')
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'rebase', '--continue'], {
      cwd: wt,
      env: { ...process.env, GIT_EDITOR: 'true' },
    })
  })
  assert.deepEqual(hit, [1])
  assert.equal(git(work, 'show', 'origin/a:a.txt'), 'both')
})

test('after a rebase, your own branch follows only when nothing of yours is lost', async () => {
  const { localMove } = await import('./actions.ts')
  assert.equal(localMove({ exists: false, atOld: false, behindOld: false, checkedOut: false }), 'none')
  assert.equal(localMove({ exists: true, atOld: true, behindOld: true, checkedOut: false }), 'ref')
  assert.equal(localMove({ exists: true, atOld: false, behindOld: true, checkedOut: true }), 'checkout')
  assert.equal(localMove({ exists: true, atOld: false, behindOld: false, checkedOut: false }), 'keep') // unpushed commits
})

test('a local branch with commits never pushed is left alone by the rebase', async () => {
  const { root, work } = setup()
  git(work, 'checkout', '-q', 'b')
  commit(work, 'mine.txt', 'unpushed\n')
  git(work, 'checkout', '-q', 'develop')
  const mine = git(work, 'rev-parse', 'b')
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  await rebaseChain(work, join(root, 'wt'), chain, () => {
    throw new Error('no conflict expected')
  })
  assert.equal(git(work, 'rev-parse', 'b'), mine)
  assert.equal(git(work, 'rev-parse', 'a'), git(work, 'rev-parse', 'origin/a')) // a had nothing of its own: it follows
})

test('a local branch left at the tip of an earlier rebase follows too: GitHub had every commit on it', async () => {
  const { root, work } = setup()
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  await rebaseChain(work, join(root, 'wt'), chain, () => {
    throw new Error('no conflict expected')
  })
  git(work, 'update-ref', 'refs/heads/b', git(work, 'rev-parse', 'origin/b@{1}')) // b back at the first rebase's tip
  git(work, 'checkout', '-q', 'develop')
  commit(work, 'e.txt', 'e\n')
  git(work, 'push', '-q', 'origin', 'develop')
  await rebaseChain(work, join(root, 'wt'), chain, () => {
    throw new Error('no conflict expected')
  })
  assert.equal(git(work, 'rev-parse', 'b'), git(work, 'rev-parse', 'origin/b'))
})

test("gh stack's record follows the rebase, and a stale checkout follows even when nothing moves now", async () => {
  const { root, work } = setup()
  const stale = { a: git(work, 'rev-parse', 'a'), b: git(work, 'rev-parse', 'b') }
  writeFileSync(
    join(work, '.git', 'gh-stack'),
    JSON.stringify({
      stacks: [
        {
          branches: [
            { branch: 'a', head: stale.a, base: 'old' },
            { branch: 'b', head: stale.b, base: stale.a },
          ],
        },
      ],
    }),
  )
  writeFileSync(join(work, '.git', 'gh-stack-operation.lock'), '') // gh stack leaves its (empty) lock files on disk
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  await rebaseChain(work, join(root, 'wt'), chain, () => {
    throw new Error('no conflict expected')
  })
  const rec = JSON.parse(readFileSync(join(work, '.git', 'gh-stack'), 'utf8')).stacks[0].branches
  assert.deepEqual(
    rec.map((b: { head: string }) => b.head),
    [git(work, 'rev-parse', 'origin/a'), git(work, 'rev-parse', 'origin/b')],
  )
  assert.equal(rec[0].base, git(work, 'rev-parse', 'origin/develop'))
  assert.equal(rec[1].base, git(work, 'rev-parse', 'origin/a'))
  // a checkout left behind by an earlier rebase: the next run has nothing to rebase, yet it catches up
  git(work, 'update-ref', 'refs/heads/a', stale.a)
  assert.equal(
    await rebaseChain(work, join(root, 'wt'), chain, () => {
      throw new Error('no conflict expected')
    }),
    'already up to date',
  )
  assert.equal(git(work, 'rev-parse', 'a'), git(work, 'rev-parse', 'origin/a'))
})

test('a push into the middle of a stack: the reviewed PR above merges it in, the unreviewed one is rebased', async () => {
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 't'
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t'
  const { root, work } = setup()
  git(work, 'checkout', '-q', 'b')
  git(work, 'checkout', '-q', '-b', 'c')
  commit(work, 'c.txt', 'c\n')
  git(work, 'push', '-q', 'origin', 'c')
  // an agent pushes a fix onto a, plainly, the way the revise skill does
  git(work, 'checkout', '-q', 'a')
  commit(work, 'fix.txt', 'fix\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', 'develop')
  const oldB = git(work, 'rev-parse', 'origin/b')
  const stack = [
    { number: 1, base: 'develop', head: 'a', merge: true },
    { number: 2, base: 'a', head: 'b', merge: true },
    { number: 3, base: 'b', head: 'c', merge: false },
  ]
  assert.equal(
    await alignChain(work, join(root, 'wt'), stack, () => {
      throw new Error('no conflict expected')
    }),
    '#2, #3 now have the branch below',
  )
  git(work, 'fetch', '-q', 'origin')
  // b kept its history: a merge whose first parent is the b reviewers saw
  assert.equal(git(work, 'rev-parse', 'origin/b^1'), oldB)
  assert.equal(git(work, 'rev-parse', 'origin/b^2'), git(work, 'rev-parse', 'origin/a'))
  // c, never reviewed, is its own commit on the new b
  assert.equal(git(work, 'rev-parse', 'origin/c~1'), git(work, 'rev-parse', 'origin/b'))
  assert.equal(git(work, 'log', '-1', '--format=%s', 'origin/c'), 'c.txt')
  // your checkout follows
  assert.equal(git(work, 'rev-parse', 'c'), git(work, 'rev-parse', 'origin/c'))
  assert.equal(
    await alignChain(work, join(root, 'wt'), stack, () => {
      throw new Error('nothing to do')
    }),
    'already aligned',
  )
})

test("the repo's commit hooks don't run on Concierge's own merges: a worktree never has their install", async () => {
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 't'
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t'
  const { root, work } = setup()
  git(work, 'checkout', '-q', 'a')
  commit(work, 'fix.txt', 'fix\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', 'develop')
  // then a pre-commit hook that fails, the way husky's does where it was never installed
  const hooks = join(root, 'hooks')
  execFileSync('mkdir', ['-p', hooks])
  for (const h of ['pre-commit', 'pre-merge-commit']) {
    writeFileSync(join(hooks, h), '#!/bin/sh\nexit 1\n')
    execFileSync('chmod', ['+x', join(hooks, h)])
  }
  git(work, 'config', 'core.hooksPath', hooks)
  const stack = [
    { number: 1, base: 'develop', head: 'a', merge: true },
    { number: 2, base: 'a', head: 'b', merge: true },
  ]
  assert.equal(
    await alignChain(work, join(root, 'wt'), stack, () => {
      throw new Error('the hook stopped the merge')
    }),
    '#2 now has the branch below',
  )
})

test('a PR counts as reviewed once someone reviewed it', () => {
  assert.equal(reviewed({ seenReviews: [], reviewDecision: 'REVIEW_REQUIRED' }), false)
  assert.equal(reviewed({ seenReviews: ['1'], reviewDecision: null }), true)
  assert.equal(reviewed({ reviewDecision: 'APPROVED' }), true)
})

test('a chain of your PRs is linked into one GitHub stack only when that is clear-cut', () => {
  const s = (number: number) => ({ ghStack: { number, position: 1, size: 2 } }),
    none = { ghStack: null }
  assert.equal(stackLink([s(7), s(7)], true), 'ok')
  assert.equal(stackLink([s(7), none], true), 'link') // the top one never made it into the stack below
  assert.equal(stackLink([none, none], true), 'link') // no stack yet: link creates one
  assert.equal(stackLink([s(7), none], false), 'ask') // someone else's PR in the chain
  assert.equal(stackLink([s(7), none, s(9)], true), 'ask') // two stacks: not ours to merge
  assert.equal(stackLink([s(7), s(9)], true), 'ask')
  assert.equal(stackLink([s(7), {}], true), 'wait') // not read yet
})

test('two unreviewed PRs in a row: the second carries only its own commits, not the old copies of the one below', async () => {
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 't'
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t'
  const { root, work } = setup()
  git(work, 'checkout', '-q', 'b')
  git(work, 'checkout', '-q', '-b', 'c')
  commit(work, 'c.txt', 'c\n')
  git(work, 'push', '-q', 'origin', 'c')
  // a is amended and force-pushed: its old commit is gone, a new one in its place (both touch the same file)
  git(work, 'checkout', '-q', 'a')
  writeFileSync(join(work, 'a.txt'), 'a, amended\n')
  git(work, 'commit', '-qam', 'a.txt'.concat(' (amended)'), '--amend')
  git(work, 'push', '-q', '-f', 'origin', 'a')
  git(work, 'checkout', '-q', 'develop')
  git(work, 'fetch', '-q', 'origin')
  const stack = [
    { number: 1, base: 'develop', head: 'a', merge: false },
    { number: 2, base: 'a', head: 'b', merge: false },
    { number: 3, base: 'b', head: 'c', merge: false },
  ]
  assert.equal(
    await alignChain(work, join(root, 'wt'), stack, () => {
      throw new Error("no conflict expected: only each branch's own commits move")
    }),
    '#2, #3 now have the branch below',
  )
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a'))
  assert.equal(git(work, 'rev-parse', 'origin/c~1'), git(work, 'rev-parse', 'origin/b'))
  assert.deepEqual(git(work, 'log', '--format=%s', 'origin/develop..origin/c').split('\n'), [
    'c.txt',
    'b.txt',
    'a.txt (amended)',
  ])
})

test('Publish lands a ledger fix on PR 2 of 3: 2 changes, 3 restacks onto it, 1 stays, the base is not moved', async () => {
  const { root, work } = setup()
  git(work, 'checkout', '-q', 'b')
  git(work, 'checkout', '-q', '-b', 'c')
  commit(work, 'c.txt', 'c\n')
  git(work, 'push', '-q', 'origin', 'c')
  git(work, 'checkout', '-q', 'develop')
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop') // develop moves on
  // an agent's fix on b, in its own worktree, then taken into the ledger
  const wt = join(root, 'agent')
  git(work, 'worktree', 'add', '-q', '--detach', wt, 'origin/b')
  commit(wt, 'fb.txt', 'fix b\n')
  const ledger: Record<string, Fix> = {}
  const fix = record(ledger, 'r#2', 'b', await harvest(work, 'b', git(wt, 'rev-parse', 'HEAD'))) as Fix
  const a0 = git(work, 'rev-parse', 'origin/a'),
    c0 = git(work, 'rev-parse', 'origin/c')
  const three = [...chain, { number: 3, base: 'b', head: 'c' }].map((p) => ({ ...p, merge: false }))
  const dir = join(root, 'wt'),
    gitP = async (args: string[], cwd = work) => git(cwd, ...args)
  const outcomes: { state: string }[] = []
  await alignChain(
    work,
    dir,
    three,
    () => {
      throw new Error('no conflict expected')
    },
    () => {},
    {
      has: (i) => i === 1,
      go: async () => {
        outcomes.push(
          ...(await applyFixes(gitP, dir, [fix], async () => {
            throw new Error('no conflict expected')
          })),
        )
      },
    },
  )
  git(work, 'fetch', '-q', 'origin')
  assert.deepEqual(
    outcomes.map((o) => o.state),
    ['landed'],
  )
  assert.equal(git(work, 'rev-parse', 'origin/a'), a0) // untouched
  assert.equal(git(work, 'show', 'origin/b:fb.txt'), 'fix b')
  assert.notEqual(git(work, 'rev-parse', 'origin/c'), c0)
  assert.equal(git(work, 'rev-parse', 'origin/c~1'), git(work, 'rev-parse', 'origin/b')) // c: its own commit on the new b
  assert.throws(() => git(work, 'show', 'origin/c:d.txt')) // develop's new commit was not pulled in
})

test('a tool run in a pool worktree checks out there, pushes, and leaves the worktree for the next one', async () => {
  const { WT_DIR } = await import('./config.ts')
  const { POOL_SCRIPT } = await import('./gate.ts')
  const { chmodSync, existsSync } = await import('node:fs')
  const { root, work } = setup()
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  git(work, 'checkout', '-q', 'a')
  commit(work, 'a2.txt', 'a2\n')
  git(work, 'push', '-q', 'origin', 'a')
  git(work, 'checkout', '-q', 'develop') // b now behind a
  const tool = join(root, 'concierge-wt')
  writeFileSync(tool, POOL_SCRIPT(join(WT_DIR, 'pool')))
  chmodSync(tool, 0o755)
  const dir = execFileSync(tool, ['origin/a'], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, CONCIERGE_RUN: '', CONCIERGE_WT_FOR: 'a,b', CONCIERGE_WT_NOINSTALL: '1' },
  }).trim()
  assert.ok(dir.startsWith(join(WT_DIR, 'pool')))
  await alignChain(
    work,
    dir,
    chain.map((p) => ({ ...p, merge: false })),
    () => {
      throw new Error('no conflict expected')
    },
  )
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a')) // b restacked onto a
  assert.ok(existsSync(dir), 'the pool worktree stays for the next run')
  const lease = readFileSync(join(dir, '..', '.leases', dir.split('/').pop()!), 'utf8')
  assert.match(lease, / a,b\n$/) // taken for both PRs: the Circuit shows it on each
})

// the live case: after Publish, #5856's fixes landed and the push moved its head, but state kept the old head until the next sync,
// so the old head's red CI showed again (no fix pending, nothing purple left)
test('a push of ours moves the PR head at once: the old head red is gone, a new head red still shows', async () => {
  const { movedTo } = await import('./actions.ts')
  const { ciRed } = await import('./flow.ts')
  const red = (sha: string) => ({ sha, state: 'failure' as const, sig: `${sha}|CI passed@17:08:50Z` })
  const prs = {
    a: { repo: 'o/r', number: 5856, headSha: 'h1', ci: red('h1') },
    b: { repo: 'o/r', number: 5860, headSha: 'k1', ci: red('k1') }, // not moved: keeps its red
    c: { repo: 'o/other', number: 5856, headSha: 'z1', ci: red('z1') }, // same number, other repo: untouched
  } as any
  assert.equal(ciRed(prs.a), true)
  movedTo('o/r', [{ p: { number: 5856 }, to: 'h2' }], prs)
  assert.equal(prs.a.headSha, 'h2')
  assert.equal(ciRed(prs.a), false, 'the old head red is not the new head verdict')
  assert.equal(ciRed(prs.b), true)
  assert.equal(prs.c.headSha, 'z1')
  // the sync reads the new head: green stays green, a new failure is red again
  prs.a.ci = { sha: 'h2', state: 'success' }
  assert.equal(ciRed(prs.a), false)
  prs.a.ci = red('h2')
  assert.equal(ciRed(prs.a), true)
  // a finished run's steps are dropped as the sync would on a moved head; a move to the same head changes nothing
  prs.b.job = {
    state: 'done',
    endedAt: new Date(Date.now() - 600_000).toISOString(),
    next: { steps: ['Publish'], decisions: [], actions: [] },
  }
  movedTo('o/r', [{ p: { number: 5860 }, to: 'k1' }], prs)
  assert.deepEqual(prs.b.job.next.steps, ['Publish'])
  movedTo('o/r', [{ p: { number: 5860 }, to: 'k2' }], prs)
  assert.deepEqual(prs.b.job.next.steps, [])
})

test("a .git that can't be written is a permission problem, said at once: never handed to the conflict resolver", async () => {
  const { root, work } = setup()
  commit(work, 'd.txt', 'd\n')
  git(work, 'push', '-q', 'origin', 'develop')
  git(work, 'fetch', '-q', 'origin')
  // the object store as another user's run left it: readable, not writable
  const objects = join(work, '.git', 'objects'),
    dirs = [objects, ...readdirSync(objects).map((d) => join(objects, d))]
  for (const d of dirs) chmodSync(d, 0o555)
  let asked = 0
  try {
    await assert.rejects(
      rebaseChain(work, join(root, 'wt'), chain, async () => {
        asked++
      }),
      (e: Error) => {
        assert.ok(e instanceof Classed, e.message)
        assert.equal((e as Classed).kind, 'permission')
        assert.equal((e as Classed).remedy?.act, 'side')
        assert.match(e.message, /nothing was pushed/)
        return true
      },
    )
  } finally {
    for (const d of dirs) chmodSync(d, 0o755)
  }
  assert.equal(asked, 0) // no agent was asked to resolve a conflict that isn't one
  assert.equal(git(work, 'rev-parse', 'origin/a'), git(work, 'ls-remote', 'origin', 'refs/heads/a').split('\t')[0]) // nothing moved on the remote
})

test("what a restart cut runs again once: a stack's run as one, each of its PRs told; an older interruption and other tools are left", () => {
  const led: Record<string, string> = {},
    took = (k: string) => onceIn(led, k, 600_000, Date.parse('2026-01-01T00:00:00Z'))
  const op = (action: string, label: string, o: object = {}) => ({
    action,
    label,
    state: 'failed' as const,
    interrupted: true,
    ...o,
  })
  const cutOps: Parameters<typeof interruptedRuns>[0] = [
    ['o/r#11', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#12', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#13', op('smart-rebase', 'Smart rebase (stack of 3)', { scope: 'stack' })],
    ['o/r#20', op('smart-rebase', 'Smart rebase', { scope: 'this' })],
    ['o/r#31', op('publish', 'Smart publish (stack of 2)')],
    ['o/r#32', op('publish', 'Smart publish (stack of 2)')],
    ['o/r#40', op('rerun-ci', 'Re-run failed checks', { scope: 'this' })], // not one that resumes by itself
    ['o/r#41', op('smart-rebase', 'Smart rebase', { interrupted: false })], // failed on its own: yours to retry
    ['o/r#42', op('smart-rebase', 'Smart rebase', { state: 'done' })],
  ]
  const runs = interruptedRuns(cutOps, took)
  assert.deepEqual(
    runs.map((r) => [r.id, r.action, r.scope, r.notes]),
    [
      ['o/r#11', 'smart-rebase', 'stack', ['o/r#11', 'o/r#12', 'o/r#13']],
      ['o/r#20', 'smart-rebase', 'this', ['o/r#20']],
      ['o/r#32', 'publish', 'stack', ['o/r#31', 'o/r#32']], // no scope kept: from its topmost PR, as the stack
    ],
  )
  assert.equal(runs[0].text, 'Concierge restarted while it was rebasing: nothing was pushed. It runs again now.')
  assert.equal(
    runs[2].text,
    'Concierge restarted while it was publishing. It runs again now, and lands only what is still left.',
  ) // its fast part may have landed
  // the same interruption again (a second start within minutes): nothing runs twice
  assert.deepEqual(interruptedRuns(cutOps, took), [])
})
