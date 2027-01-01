import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { restackChain } from './actions.ts'
import { landMerge, linkStack } from './ghstack.ts'
import { conflictOf, pushLeased, rebaseStack, scratchClone, type Conflict } from './worktree/restack.ts'
import { state, type Pr } from './store.ts'
// these pushes and writes are a person's click (to local bare repos and a fake gh): the switch on lets them out
;(state.settings as { publish?: boolean }).publish = true

const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim()
const commit = (cwd: string, file: string, body: string) => {
  writeFileSync(join(cwd, file), body)
  git(cwd, 'add', '.')
  git(cwd, 'commit', '-qm', file)
}

/** A `gh` on PATH that answers `gh api` from `responses` and does gh stack's init and rebase on real repositories. */
function fakeGh(responses: Record<string, { status: number; body?: unknown }[]> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'fake-gh-')),
    bin = join(root, 'bin'),
    dir = join(root, 'state')
  mkdirSync(bin)
  mkdirSync(dir)
  writeFileSync(join(dir, 'responses.json'), JSON.stringify(responses))
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec node ${join(import.meta.dirname, 'fake-gh.mjs')} "$@"\n`)
  chmodSync(join(bin, 'gh'), 0o755)
  process.env.PATH = `${bin}:${process.env
    .PATH!.split(':')
    .filter((p) => !p.startsWith(tmpdir() + '/fake-gh-'))
    .join(':')}`
  process.env.FAKE_GH_DIR = dir
  return {
    calls: () =>
      readFileSync(join(dir, 'calls.log'), 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as string[]),
  }
}

/** origin with develop ← a ← b (PRs 1 and 2), your clone `work` with its own branches. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'ghstack-')),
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
  ]) {
    git(work, 'checkout', '-q', '-b', b)
    commit(work, f, `${b}\n`)
    git(work, 'push', '-q', 'origin', b)
  }
  git(work, 'checkout', '-q', 'develop')
  return { root, work, origin }
}
const chain = [
  { number: 1, base: 'develop', head: 'a' },
  { number: 2, base: 'a', head: 'b' },
]
const prs = (work: string) =>
  chain.map((c) => ({
    ...c,
    id: `o/r#${c.number}`,
    repo: 'o/r',
    headSha: git(work, 'rev-parse', `origin/${c.head}`),
  })) as unknown as Pr[]
const noConflict = async () => {
  throw new Error('no conflict expected')
}
const moveDevelop = (work: string, file = 'd.txt', body = 'd\n') => {
  git(work, 'checkout', '-q', 'develop')
  commit(work, file, body)
  git(work, 'push', '-q', 'origin', 'develop')
}

test('the fake gh: calls made at the same moment each get an answer of their own', async () => {
  const n = 24
  fakeGh({ 'GET turns': Array.from({ length: n }, (_, turn) => ({ status: 200, body: { turn } })) })
  const answers = await Promise.all(
    Array.from({ length: n }, () => promisify(execFile)('gh', ['api', '-X', 'GET', 'turns'])),
  )
  const turns = answers.map(({ stdout }) => JSON.parse(stdout.split('\r\n\r\n')[1]).turn as number)
  assert.deepEqual(
    turns.sort((a, b) => a - b),
    Array.from({ length: n }, (_, turn) => turn),
  )
})

test('link: a new stack from PRs in none, or the missing PRs added on top of the stack that holds the lower ones', async () => {
  const none = [{ status: 200, body: {} }]
  const g = fakeGh({
    'GET repos/o/r/pulls/1': none,
    'GET repos/o/r/pulls/2': none,
    'POST repos/o/r/stacks': [{ status: 201, body: {} }],
  })
  assert.match(await linkStack('o/r', [1, 2]), /#1, #2 into one stack/)
  const post = g.calls().find((c) => c.includes('POST'))!
  assert.ok(post.includes('pull_requests[]=1') && post.includes('pull_requests[]=2'), post.join(' '))
  assert.ok(post.includes('2026-03-10') || post.some((x) => x.includes('2026-03-10')), 'the Stacks API version')

  const h = fakeGh({
    'GET repos/o/r/pulls/1': [
      { status: 200, body: { stack: { id: 1, number: 7, position: 1, size: 2, base: { ref: 'develop', sha: 'x' } } } },
    ],
    'GET repos/o/r/pulls/2': [
      { status: 200, body: { stack: { id: 1, number: 7, position: 2, size: 2, base: { ref: 'develop', sha: 'x' } } } },
    ],
    'GET repos/o/r/pulls/3': none,
    'POST repos/o/r/stacks/7/add': [{ status: 200, body: {} }],
  })
  assert.equal(await linkStack('o/r', [1, 2]), 'already one stack on GitHub')
  assert.match(await linkStack('o/r', [1, 2, 3]), /added #3 to stack 7/)
  assert.ok(
    h
      .calls()
      .some((c) => c.includes('POST') && c.includes('pull_requests[]=3') && c.includes('repos/o/r/stacks/7/add')),
  )
})

test('link: two stacks, or a stack that ends elsewhere, are left to a person', async () => {
  fakeGh({
    'GET repos/o/r/pulls/1': [{ status: 200, body: { stack: { number: 7, position: 1, size: 1 } } }],
    'GET repos/o/r/pulls/2': [{ status: 200, body: { stack: { number: 9, position: 1, size: 1 } } }],
  })
  await assert.rejects(linkStack('o/r', [1, 2]), /2 different stacks/)
  fakeGh({
    'GET repos/o/r/pulls/1': [{ status: 200, body: { stack: { number: 7, position: 1, size: 3 } } }],
    'GET repos/o/r/pulls/2': [{ status: 200, body: {} }],
  })
  await assert.rejects(linkStack('o/r', [1, 2]), /doesn't end where #2 begins/)
})

const keep = () => {
  const k = { uuid: undefined as string | undefined }
  return {
    k,
    keep: { get: () => k.uuid, set: (u: string) => void (k.uuid = u), clear: () => void (k.uuid = undefined) },
  }
}
const merged = '#3 merged'

test('land: merge-async answers pending, the poll goes pending then merged; the uuid is kept until it ends', async () => {
  const g = fakeGh({
    'PUT repos/o/r/pulls/3/merge-async': [
      { status: 202, body: { status: 'pending', details: { uuid: 'u1', expected_head_sha: 'x' } } },
    ],
    'GET repos/o/r/pulls/3/merge-async/u1': [
      { status: 200, body: { status: 'pending', details: { message: 'Merge request is in progress.', uuid: 'u1' } } },
      {
        status: 200,
        body: { status: 'merged', details: { message: 'Pull request was merged.', sha: 'abcdef1234567' } },
      },
    ],
  })
  const { k, keep: kp } = keep()
  const said: string[] = []
  const r = await landMerge('o/r', 3, 'squash', kp, { every: 1, say: (s) => said.push(s) })
  assert.ok(r.startsWith(merged) && r.includes('abcdef123'), r)
  assert.equal(k.uuid, undefined)
  assert.ok(g.calls().some((c) => c.includes('merge_method=squash')))
  assert.equal(g.calls().filter((c) => c.some((x) => x.endsWith('merge-async/u1'))).length, 2)
})

test('land: a failed merge says why, and a restart polls the kept uuid instead of asking GitHub again', async () => {
  const g = fakeGh({
    'GET repos/o/r/pulls/3/merge-async/u9': [
      { status: 200, body: { status: 'failed', details: { message: 'required check failed' } } },
    ],
  })
  const { k, keep: kp } = keep()
  k.uuid = 'u9' // a merge in flight when the server stopped
  await assert.rejects(landMerge('o/r', 3, 'squash', kp, { every: 1 }), /could not merge #3: required check failed/)
  assert.equal(k.uuid, undefined)
  assert.ok(!g.calls().some((c) => c.includes('PUT')), 'no second merge was started')
})

test('land: closed or a draft, already pending, already merged and queued are each said as what they are', async () => {
  const { keep: kp } = keep()
  fakeGh({
    'PUT repos/o/r/pulls/3/merge-async': [
      { status: 400, body: { status: 'failed', details: { message: 'Pull request is in draft.' } } },
    ],
  })
  await assert.rejects(landMerge('o/r', 3, 'merge', kp), /can't be merged: Pull request is in draft\./)
  fakeGh({ 'PUT repos/o/r/pulls/3/merge-async': [{ status: 409, body: {} }] })
  await assert.rejects(landMerge('o/r', 3, 'merge', kp), /already pending on GitHub/)
  fakeGh({
    'PUT repos/o/r/pulls/3/merge-async': [
      { status: 200, body: { status: 'merged', details: { message: 'Pull request is already merged.', sha: 's' } } },
    ],
  })
  assert.match(await landMerge('o/r', 3, 'merge', kp), /already merged or in the merge queue/)
  fakeGh({
    'PUT repos/o/r/pulls/3/merge-async': [{ status: 202, body: { details: { uuid: 'q' } } }],
    'GET repos/o/r/pulls/3/merge-async/q': [{ status: 200, body: { status: 'enqueued' } }],
  })
  assert.match(await landMerge('o/r', 3, 'merge', kp, { every: 1 }), /merge queue/)
})

test('rebase: the cascade moves a stack onto the moved base, and each branch is pushed once under its own lease', async () => {
  const { root, work } = setup()
  const g = fakeGh()
  moveDevelop(work)
  const dir = await scratchClone(work, join(root, 'scratch'))
  const r = await rebaseStack(dir, chain, noConflict, { trunk: true })
  assert.deepEqual(await pushLeased(dir, chain, r.old, r.fresh), [1, 2])
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'merge-base', 'origin/a', 'origin/develop'), git(work, 'rev-parse', 'origin/develop'))
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a')) // b keeps only its own commit, on the new a
  const names = g.calls().map((c) => c.slice(0, 2).join(' '))
  assert.ok(names.includes('stack init') && names.includes('stack rebase'))
  // run again: nothing to move, nothing pushed
  const again = await rebaseStack(await scratchClone(work, dir), chain, noConflict, { trunk: true })
  assert.deepEqual(again.fresh, again.old)
  assert.deepEqual(await pushLeased(dir, chain, again.old, again.fresh), [])
})

test('rebase: without the trunk only the branches move onto each other, the base stays where it is', async () => {
  const { root, work } = setup()
  fakeGh()
  git(work, 'checkout', '-q', 'a')
  commit(work, 'fix.txt', 'fix\n')
  git(work, 'push', '-q', 'origin', 'a')
  moveDevelop(work)
  const dir = await scratchClone(work, join(root, 'scratch'))
  const r = await rebaseStack(dir, chain, noConflict, { trunk: false })
  assert.equal(r.fresh[0], r.old[0])
  assert.deepEqual(await pushLeased(dir, chain, r.old, r.fresh), [2])
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a'))
  assert.throws(() => git(work, 'show', 'origin/b:d.txt')) // develop's new commit was not pulled in
})

test('rebase: a conflict (exit 3) goes to the resolver with the files and the worktree; its result is continued and pushed', async () => {
  const { root, work } = setup()
  const g = fakeGh()
  moveDevelop(work, 'a.txt', 'develop wrote this\n')
  const dir = await scratchClone(work, join(root, 'scratch'))
  const seen: Conflict[] = []
  const r = await rebaseStack(
    dir,
    chain,
    async (c) => {
      seen.push(c)
      writeFileSync(join(c.worktree, 'a.txt'), 'both\n')
      git(c.worktree, 'add', 'a.txt')
    },
    { trunk: true },
  )
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0].files, ['a.txt'])
  assert.equal(realpathSync(seen[0].worktree), realpathSync(dir))
  assert.ok(g.calls().some((c) => c[1] === 'rebase' && c.includes('--continue')))
  await pushLeased(dir, chain, r.old, r.fresh)
  git(work, 'fetch', '-q', 'origin')
  assert.equal(git(work, 'show', 'origin/a:a.txt'), 'both')
  assert.equal(git(work, 'rev-parse', 'origin/b~1'), git(work, 'rev-parse', 'origin/a')) // the cascade went on past the conflict
})

test('rebase: a resolver that gives up aborts the rebase, every branch as it was, and nothing is pushed', async () => {
  const { root, work } = setup()
  const g = fakeGh()
  moveDevelop(work, 'a.txt', 'develop wrote this\n')
  const was = git(work, 'ls-remote', 'origin')
  const dir = await scratchClone(work, join(root, 'scratch'))
  await assert.rejects(
    rebaseStack(dir, chain, async () => void (await Promise.reject(new Error('the agent could not resolve it'))), {
      trunk: true,
    }),
    /could not resolve/,
  )
  assert.ok(g.calls().some((c) => c[1] === 'rebase' && c.includes('--abort')))
  assert.equal(git(work, 'ls-remote', 'origin'), was)
})

test('push: a branch someone else pushed meanwhile stops all of it, and says which PR', async () => {
  const { root, work, origin } = setup()
  fakeGh()
  moveDevelop(work)
  const dir = await scratchClone(work, join(root, 'scratch'))
  const r = await rebaseStack(dir, chain, noConflict, { trunk: true })
  // another person pushes to b, the middle of the stack as far as they are concerned
  const other = join(root, 'other')
  git(root, 'clone', '-q', origin, other)
  git(other, 'checkout', '-q', 'b')
  commit(other, 'theirs.txt', 'theirs\n')
  git(other, 'push', '-q', 'origin', 'b')
  const theirs = git(other, 'rev-parse', 'HEAD'),
    aWas = git(work, 'ls-remote', 'origin', 'refs/heads/a').split('\t')[0]
  await assert.rejects(pushLeased(dir, chain, r.old, r.fresh), /#2 changed on GitHub since Concierge last saw it/)
  assert.equal(git(work, 'ls-remote', 'origin', 'refs/heads/b').split('\t')[0], theirs) // theirs survives
  assert.equal(git(work, 'ls-remote', 'origin', 'refs/heads/a').split('\t')[0], aWas) // and a was not pushed either
})

test('Smart rebase on a stack: pushed, and your own checkout follows, except a branch with commits never pushed', async () => {
  const { work } = setup()
  fakeGh()
  git(work, 'checkout', '-q', 'b')
  commit(work, 'mine.txt', 'unpushed\n')
  git(work, 'checkout', '-q', 'develop')
  const mine = git(work, 'rev-parse', 'b')
  moveDevelop(work)
  git(work, 'fetch', '-q', 'origin')
  const msgs: string[] = []
  const out = await restackChain(work, prs(work), (a) => void ('text' in a && msgs.push(a.text)), {
    trunk: true,
    push: true,
  })
  assert.match(out, /^rebased and pushed #1 \(was [0-9a-f]{9}\), #2 \(was [0-9a-f]{9}\)$/) // where each was, to go back
  assert.equal(git(work, 'rev-parse', 'a'), git(work, 'rev-parse', 'origin/a')) // had nothing of its own: follows
  assert.equal(git(work, 'rev-parse', 'b'), mine) // yours to sort out
  assert.ok(msgs.some((m) => m.includes('has commits that are not on GitHub')))
  assert.equal(await restackChain(work, prs(work), () => {}, { trunk: true, push: true }), 'already up to date')
})

test('Smart rebase held for a Publish: the rebased commits stay in the clone, nothing is pushed', async () => {
  const { work } = setup()
  fakeGh()
  moveDevelop(work)
  const was = git(work, 'ls-remote', 'origin')
  const list = prs(work)
  state.prs['o/r#1'] = list[0]
  state.prs['o/r#2'] = list[1]
  const { config } = await import('./store.ts')
  config.repos['o/r'] = work
  try {
    assert.match(
      await restackChain(work, list, () => {}, { trunk: true, push: false }),
      /^rebased here, not pushed yet: #1, #2/,
    )
    assert.equal(git(work, 'ls-remote', 'origin'), was)
    assert.equal(
      git(work, 'rev-parse', 'refs/concierge/rebased/2~1'),
      git(work, 'rev-parse', 'refs/concierge/rebased/1'),
    )
    assert.equal(list[0].rebased?.from, git(work, 'rev-parse', 'origin/a'))
  } finally {
    delete state.prs['o/r#1']
    delete state.prs['o/r#2']
    delete config.repos['o/r']
  }
})

test("the scratch clone is Concierge's own: your branches and worktrees are never touched, and a cut run leaves nothing behind", async () => {
  const { root, work } = setup()
  fakeGh()
  git(work, 'checkout', '-q', 'a') // a is checked out in your clone: gh stack could not check it out there
  moveDevelop(work)
  git(work, 'checkout', '-q', 'a')
  const before = git(work, 'for-each-ref')
  const dir = await scratchClone(work, join(root, 'scratch'))
  await rebaseStack(dir, chain, noConflict, { trunk: true })
  assert.equal(
    git(work, 'for-each-ref', 'refs/heads'),
    before
      .split('\n')
      .filter((l) => l.includes('refs/heads'))
      .join('\n'),
  )
  // a rebase cut off mid-way (a restart) is cleared by the next run
  const again = await scratchClone(work, dir)
  assert.deepEqual(
    readdirSync(join(again, '.git')).filter((f) => f.startsWith('rebase')),
    [],
  )
})

test('a guard: Concierge never runs `gh stack push` or `gh stack sync`, which force-push every branch of the stack from wherever they run', () => {
  const src = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => [f, readFileSync(join(import.meta.dirname, f), 'utf8')])
  const bad = /gh stack (push|sync)\b|['"`]stack['"`],\s*['"`](push|sync)['"`]|stack (push|sync) /
  for (const [f, text] of src) {
    // comments that say never are the guard's own reason
    const code = text
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n')
    assert.ok(!bad.test(code), `${f} runs gh stack push or sync`)
  }
})

test('conflictOf reads what the real gh stack prints on stderr: the worktree first, then "  C path (lines a–b)" per file', () => {
  const real = `⚠ Rebasing s2 onto s1 — conflict
Conflict worktree: /tmp/a b/scratch
Resolve and stage files in that worktree; continuation may be run from any worktree.

Conflicted files:
  C f2.txt (lines 1–5)
  C src/with space.ts (lines 10–12)

To resolve:
  1. Open each conflicted file and look for conflict markers:
`
  assert.deepEqual(conflictOf(real), { worktree: '/tmp/a b/scratch', files: ['f2.txt', 'src/with space.ts'] })
})
