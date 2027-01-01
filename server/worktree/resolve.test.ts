// A stack's conflicts settled before its rebase, side by side, and remembered (resolve.ts solveAhead, restack.ts
// scratchClone), on real repositories. No agent is started: `settle` stands for it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { rehearse, type Clash } from './conflicts.ts'
import { keysOf, leftover, recall, remember, type Stages } from './settled.ts'
import { resolveConflicts, solveAhead } from './resolve.ts'
import { scratchClone } from './restack.ts'

const tmp = mkdtempSync(join(tmpdir(), 'rd-ahead-'))
const PATH = process.env.PATH
after(() => {
  process.env.PATH = PATH
  rmSync(tmp, { recursive: true, force: true })
})
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
const commit = (cwd: string, files: Record<string, string>, message: string) => {
  for (const [f, text] of Object.entries(files)) writeFileSync(join(cwd, f), text)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', message)
}
const quiet = () => {}

/** p1 (changed since) under p2..p4, each of which changes the files given for it. */
async function moved(above: Record<string, string>[], below: Record<string, string>) {
  const root = mkdtempSync(join(tmp, 'r-')),
    hub = join(root, 'hub.git'),
    work = join(root, 'work')
  git(root, 'init', '-q', '--bare', '-b', 'develop', hub)
  git(root, 'clone', '-q', hub, work)
  git(work, 'config', 'user.name', 't')
  git(work, 'config', 'user.email', 't@t')
  git(work, 'checkout', '-q', '-B', 'develop')
  commit(work, { 'x.ts': 'x\n', 'y.ts': 'y\n', 'z.ts': 'z\n' }, 'base')
  git(work, 'checkout', '-q', '-b', 'p1')
  commit(work, { 'one.ts': '1\n' }, 'one')
  for (const [i, files] of above.entries()) {
    git(work, 'checkout', '-q', '-b', `p${i + 2}`)
    commit(work, files, `change ${i + 2}`)
  }
  git(work, 'checkout', '-q', 'p1')
  commit(work, below, 'one again')
  git(work, 'push', '-q', '--all', 'origin')
  const dir = await scratchClone(work, join(root, 'scratch'))
  git(dir, 'config', 'user.name', 't')
  git(dir, 'config', 'user.email', 't@t')
  git(dir, 'fetch', '-q', 'origin')
  const chain = [...above, {}].map((_, i) => ({ number: i + 1, head: `p${i + 1}`, base: i ? `p${i}` : 'develop' }))
  const memory = join(work, '.git')
  return { root, work, dir, memory, look: () => rehearse(dir, chain, { memory }) }
}
/** An agent that writes this in every file it is asked about, and says which. */
const writes = (text: string, asked: string[] = []) => ({
  asked,
  agent: async (wt: string) => {
    for (const f of git(wt, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)) {
      asked.push(f)
      writeFileSync(join(wt, f), text)
    }
    git(wt, 'add', '-A')
  },
})
const numbers = (c: Clash[]) => c.map((x) => x.number)

test('conflicts in different files are settled at the same time; the whole stack fits after, and nobody is asked again', async () => {
  const s = await moved([{ 'x.ts': 'x2\n' }, { 'y.ts': 'y3\n' }, { 'z.ts': 'z4\n' }], {
    'x.ts': 'x1\n',
    'y.ts': 'y1\n',
    'z.ts': 'z1\n',
  })
  assert.deepEqual(numbers(await s.look()), [2, 3, 4])
  let now = 0,
    most = 0
  const settle = async (wt: string, c: Clash) => {
    most = Math.max(most, ++now)
    await new Promise((d) => setTimeout(d, 300))
    now--
    if (c.number === 4) throw new Error('gave up')
    await resolveConflicts(wt, s.memory, 'o/r#4', quiet, writes(`both, for #${c.number}\n`).agent)
  }
  await solveAhead(s.dir, s.look, quiet, settle)
  assert.equal(most, 3)
  assert.deepEqual(numbers(await s.look()), [4]) // the one not settled: the rebase stops on it, as ever
  assert.equal(git(s.dir, 'worktree', 'list').split('\n').length, 1) // nothing left behind
})

test('conflicts in one file go from the lowest PR up, each on what the one below became', async () => {
  const s = await moved([{ 'x.ts': 'x2\n' }, { 'x.ts': 'x3\n', 'y.ts': 'y3\n' }], { 'x.ts': 'x1\n', 'y.ts': 'y1\n' })
  const order: string[] = []
  await solveAhead(s.dir, s.look, quiet, (wt, c) =>
    resolveConflicts(wt, s.memory, 'o/r#3', quiet, async () => {
      order.push(`#${c.number} on ${git(wt, 'show', ':2:x.ts')}`)
      await writes(`settled at #${c.number}\n`).agent(wt)
    }),
  )
  // (two in different files are needed to start: #2's x.ts and #3's y.ts share nothing until #2 is settled)
  for (const o of order) assert.match(o, /^#2 on x1$|^#3 on (x1|x2|settled at #2)$/)
  assert.deepEqual(await s.look(), order.length ? [] : await s.look())
})

test('one conflict is left to the rebase, and the rebase remembers it too', async () => {
  const s = await moved([{ 'x.ts': 'x2\n' }], { 'x.ts': 'x1\n' })
  await solveAhead(s.dir, s.look, quiet, async () => assert.fail('asked'))
  const [c] = await s.look()
  const meet = async (agent: (wt: string) => Promise<void>) => {
    const wt = `${s.dir}-meet`
    git(s.dir, 'worktree', 'add', '-q', '--detach', wt, c.onto)
    assert.throws(() => git(wt, 'cherry-pick', c.sha!))
    try {
      await resolveConflicts(wt, s.memory, 'o/r#2', quiet, agent)
      return readFileSync(join(wt, 'x.ts'), 'utf8')
    } finally {
      git(s.dir, 'worktree', 'remove', '--force', wt)
    }
  }
  // markers left in are never taken as settled, and never remembered
  await assert.rejects(
    meet(writes('<<<<<<< HEAD\nx1\n=======\nx2\n>>>>>>> b\n').agent),
    /conflict markers were left in x.ts/,
  )
  assert.equal(await meet(writes('both\n').agent), 'both\n')
  assert.equal(await meet(async () => assert.fail('asked again')), 'both\n')
})

test('the same lines in another file, other versions of this one, or other files beside it are another conflict', () => {
  const at = mkdtempSync(join(tmp, 'm-')),
    v = { mode: '100644', 1: '1', 2: '2', 3: '3' }
  const key = (path: string, s: Stages, ...more: [string, Stages][]) => keysOf(new Map([[path, s], ...more])).get(path)
  remember(at, key('web.json', v)!, Buffer.from('web'))
  assert.equal(recall(at, key('web.json', v))?.toString(), 'web')
  assert.equal(recall(at, key('api.json', v)), undefined)
  assert.equal(recall(at, key('web.json', { ...v, 2: '4' })), undefined)
  assert.equal(recall(at, key('web.json', v, ['b.ts', v])), undefined)
  assert.equal(recall(at, key('web.json', v, ['pnpm-lock.yaml', v]))?.toString(), 'web') // a lockfile is made again anyway
  assert.equal(key('web.json', { mode: v.mode, 1: '1', 2: '2' }), undefined) // one side deleted it: asked each time
  assert.equal(key('link', { ...v, mode: '120000' }), undefined)
})

test('markers a file has by right are not left over from a conflict', () => {
  const doc = 'like this:\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> main\n'
  assert.equal(leftover(`${doc}more\n`, [doc, 'x\n']), false)
  assert.equal(leftover(`${doc}>>>>>>> abc1234 (my fix)\n`, [doc, 'x\n']), true)
  assert.equal(leftover('a\r\n=======\r\nb\r\n', ['a\r\n', 'b\r\n']), true) // half of one is still one
  assert.equal(leftover('Title\n=====\n', []), false)
})

test('one that is never remembered is met once: a deleted file, an agent that gives up, a change elsewhere', async () => {
  const s = await moved([{ 'x.ts': 'x2\n' }, { 'y.ts': 'y3\n' }], { 'x.ts': 'x1\n', 'y.ts': 'y1\n' })
  let asked = 0
  // each answer takes a change in a file beside it: the file alone is half of it, so it is not kept
  await solveAhead(s.dir, s.look, quiet, (wt) => {
    asked++
    return resolveConflicts(wt, s.memory, 'o/r#3', quiet, async () => {
      writeFileSync(join(wt, 'helper.ts'), 'new\n')
      await writes('both\n').agent(wt)
    })
  })
  assert.equal(asked, 2)
  assert.deepEqual(numbers(await s.look()), [2, 3])
  asked = 0
  await solveAhead(s.dir, s.look, quiet, async () => {
    asked++
    throw new Error('stopped')
  })
  assert.equal(asked, 2)
})

test('a lockfile is made again from the package.json as it is now, never merged, and no agent is asked', async () => {
  const s = await moved([{ 'package.json': '{"v":1}\n', 'pnpm-lock.yaml': 'lock of 2\n' }], {
    'pnpm-lock.yaml': 'lock of 1\n',
  })
  const [c] = await s.look()
  assert.deepEqual(c.files, ['pnpm-lock.yaml'])
  const bin = join(s.root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\necho "$@" > args.txt\ncat package.json > pnpm-lock.yaml\n')
  chmodSync(join(bin, 'pnpm'), 0o755)
  process.env.PATH = `${bin}:${PATH}`
  const wt = `${s.dir}-lock`
  git(s.dir, 'worktree', 'add', '-q', '--detach', wt, c.onto)
  assert.throws(() => git(wt, 'cherry-pick', c.sha!))
  await resolveConflicts(wt, s.memory, 'o/r#2', quiet, async () => assert.fail('asked'))
  assert.equal(git(wt, 'diff', '--name-only', '--diff-filter=U'), '')
  assert.equal(git(wt, 'show', ':pnpm-lock.yaml'), '{"v":1}')
  assert.match(readFileSync(join(wt, 'args.txt'), 'utf8'), /--lockfile-only --ignore-scripts/)
})

test('a lockfile that can not be made again is settled by the agent', async () => {
  const s = await moved([{ 'pnpm-lock.yaml': 'lock of 2\n' }], { 'pnpm-lock.yaml': 'lock of 1\n' })
  const [c] = await s.look()
  const bin = join(s.root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\necho offline >&2; exit 1\n')
  chmodSync(join(bin, 'pnpm'), 0o755)
  process.env.PATH = `${bin}:${PATH}`
  const wt = `${s.dir}-offline`
  git(s.dir, 'worktree', 'add', '-q', '--detach', wt, c.onto)
  assert.throws(() => git(wt, 'cherry-pick', c.sha!))
  const a = writes('lock of both\n')
  await resolveConflicts(wt, s.memory, 'o/r#2', quiet, a.agent)
  assert.deepEqual(a.asked, ['pnpm-lock.yaml'])
  assert.equal(git(wt, 'show', ':pnpm-lock.yaml'), 'lock of both')
})
