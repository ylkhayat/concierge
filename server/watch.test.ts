import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addWatches,
  jobCheck,
  jobText,
  runCheck,
  startJob,
  tickWatches,
  wakeText,
  watchesIn,
  withoutWatch,
  type Watch,
} from './watch.ts'
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { proseOf } from './next.ts'
import { config, state } from './store.ts'
import { deps, resetSandboxForTest } from './sandbox.ts'

// the live case: #5869's agent couldn't rerun lint while run 48054975435 was in progress, and asked you to do it later
const msg =
  'Lint is still running.\n\n```deck-watch\n[{"check": "gh run view 48054975435 --json status -q .status | grep -qx completed", "then": "gh run rerun 48054975435 --failed", "every": 60, "for": 120}]\n```'

test('a deck-watch block is read; a broken or empty one is nothing', () => {
  assert.deepEqual(watchesIn(msg), [
    {
      check: 'gh run view 48054975435 --json status -q .status | grep -qx completed',
      then: 'gh run rerun 48054975435 --failed',
      every: 60,
      for: 120,
    },
  ])
  assert.deepEqual(watchesIn('no block'), [])
  assert.deepEqual(watchesIn('```deck-watch\nnot json\n```'), [])
  assert.deepEqual(watchesIn('```deck-watch\n[{"check": "", "then": "x"}, {"check": "true"}]\n```'), []) // both fields, not empty
  assert.equal(watchesIn('```deck-watch\n{"check": "true", "then": "go"}\n```').length, 1) // one object, not an array: fine
  assert.equal(
    watchesIn(
      '```deck-watch\n' +
        JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ check: `c${i}`, then: 't' }))) +
        '\n```',
    ).length,
    5,
  ) // at most 5
})

test('the block never shows in the chat', () => {
  assert.equal(withoutWatch(msg), 'Lint is still running.\n')
  assert.equal(proseOf(msg), 'Lint is still running.')
})

test('recording: bounds on interval and time, the same check from the same run replaces the old one', () => {
  const all: Record<string, Watch> = {},
    now = Date.parse('2026-12-08T12:00:00Z')
  const [w] = addWatches(all, 'o/r#5869', 'o/r', [{ check: 'c', then: 't', every: 1, for: 99999 }], now)
  assert.equal(w.every, 30) // never more often than every 30s
  assert.equal(w.until, '2026-12-09T00:00:00.000Z') // at most 12 hours
  assert.equal(addWatches(all, 'o/r#5869', 'o/r', [{ check: 'c', then: 't2' }], now)[0].every, 60) // default 60s
  assert.equal(Object.keys(all).length, 1) // replaced, not added
  assert.equal(Object.values(all)[0].then, 't2')
  addWatches(all, 'exec:abc', 'o/r', [{ check: 'c', then: 't' }], now) // another run, the same check: its own
  assert.equal(Object.keys(all).length, 2)
})

test('the tick: not yet → kept; held → woken once and gone; out of time → woken as failed; each at its own interval', async () => {
  let t = Date.parse('2026-12-08T12:00:00Z')
  const all: Record<string, Watch> = {}
  addWatches(all, 'pr-a', 'o/r', [{ check: 'a', then: 'rerun a', every: 60, for: 10 }], t)
  addWatches(all, 'pr-b', 'o/r', [{ check: 'b', then: 'rerun b', every: 300, for: 10 }], t)
  const ok: Record<string, boolean> = { a: false, b: false },
    checked: string[] = [],
    woke: string[] = []
  const tick = () =>
    tickWatches(
      all,
      async (w) => {
        checked.push(w.check)
        return { ok: ok[w.check], out: '' }
      },
      (w, met) => {
        woke.push(`${w.key}:${met}`)
        return true
      },
      () => t,
    )
  assert.equal(await tick(), true)
  assert.deepEqual(checked, ['a', 'b'])
  assert.deepEqual(woke, []) // both checked once, neither holds
  t += 30_000
  assert.equal(await tick(), false)
  assert.equal(checked.length, 2) // too soon for either
  t += 31_000
  await tick()
  assert.deepEqual(checked, ['a', 'b', 'a']) // a's minute is up, b waits its 5
  ok.a = true
  t += 61_000
  await tick()
  assert.deepEqual(woke, ['pr-a:true'])
  assert.equal(Object.keys(all).length, 1) // a held: woken, gone
  t += 600_000
  await tick()
  assert.deepEqual(woke, ['pr-a:true', 'pr-b:false'])
  assert.equal(Object.keys(all).length, 0) // b ran out of time
  t += 600_000
  await tick()
  assert.equal(woke.length, 2) // nothing woken twice
})

test("a run that can't take the wake now keeps the watch for the next pass", async () => {
  const all: Record<string, Watch> = {}
  addWatches(all, 'k', 'o/r', [{ check: 'c', then: 't' }])
  await tickWatches(
    all,
    async () => ({ ok: true, out: '' }),
    () => false,
  )
  assert.equal(Object.keys(all).length, 1)
})

test('the check runs as a real command: exit 0 holds, anything else does not, its output is kept short', async () => {
  assert.deepEqual(await runCheck('echo done; exit 0', undefined), { ok: true, out: 'done' })
  assert.equal((await runCheck('exit 3', undefined)).ok, false)
  assert.equal((await runCheck('printf "running\\n" | grep -qx completed', undefined)).ok, false)
  assert.equal((await runCheck('printf "completed\\n" | grep -qx completed', undefined)).ok, true)
  assert.equal((await runCheck('seq 1 100', undefined)).out, '96\n97\n98\n99\n100')
})

test('what the agent is told says what it meant to do, held or not', () => {
  const w = {
    check: 'c',
    then: 'rerun the failed jobs',
    out: 'completed',
    at: '2026-12-08T12:00:00Z',
    until: '2026-12-08T14:00:00Z',
  } as Watch
  assert.match(wakeText(w, true), /holds now.*completed.*rerun the failed jobs/)
  assert.match(wakeText(w, false), /never held.*120 minutes.*rerun the failed jobs/)
})

// the live case: #6001's agent asked you to run the paid before/after eval, "needs VPN and credentials this session lacks"
test('a job in the block is read: run and then, its ref; a run needs no check', () => {
  const m =
    '```deck-watch\n[{"run": "pnpm eval day-prep --before --after", "then": "post the counts on the thread", "at": "origin/x", "for": 90}, {"run": "x"}]\n```'
  assert.deepEqual(watchesIn(m), [
    {
      check: '',
      then: 'post the counts on the thread',
      every: undefined,
      for: 90,
      run: 'pnpm eval day-prep --before --after',
      at: 'origin/x',
    },
  ])
  const all: Record<string, Watch> = {}
  const [w] = addWatches(all, 'o/r#1', 'o/r', watchesIn(m), 0)
  assert.deepEqual(w.job, { cmd: 'pnpm eval day-prep --before --after', at: 'origin/x' })
  assert.equal(w.every, 30)
  ;(w.job as NonNullable<Watch['job']>).pid = 42 // running: the same job asked again is kept, not started twice
  assert.equal(addWatches(all, 'o/r#1', 'o/r', watchesIn(m), 0)[0], w)
  assert.equal(Object.keys(all).length, 1)
})

test('a job runs in a worktree of its own, detached; the watch holds when it exits, and its agent hears the code and the output', async () => {
  const d = await mkdtemp(join(tmpdir(), 'job-')),
    tool = join(d, 'wt')
  await writeFile(tool, `#!/bin/sh\necho "taking $1 as $CONCIERGE_RUN" >&2\necho ${d}\n`)
  await chmod(tool, 0o755)
  const all: Record<string, Watch> = {}
  const [w] = addWatches(
    all,
    'o/r#1',
    'o/r',
    [{ check: '', then: 'report it', run: 'echo out here; pwd; exit 3' }],
    Date.now(),
  )
  await startJob(w, d, 'origin/b', tool, join(d, 'logs'))
  assert.ok(w.job!.pid && w.job!.dir === d)
  let held = false
  for (let i = 0; i < 50 && !held; i++) {
    held = (await jobCheck(w.check)).ok
    if (!held) await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(held)
  const t = await jobText(w, true)
  assert.match(t, /exit code 3/)
  assert.match(t, /out here/)
  assert.ok(t.includes(d))
  assert.match(t, /report it/)
})

test("a job that can't start says why at once", async () => {
  const all: Record<string, Watch> = {}
  const [w] = addWatches(all, 'k', 'o/r', [{ check: '', then: 'x', run: 'true' }])
  await startJob(w, tmpdir(), 'origin/b', '/nonexistent/concierge-wt', join(tmpdir(), 'job-logs'))
  assert.ok(w.job!.error)
  assert.equal(w.check, 'true')
  assert.match(await jobText(w, true), /couldn't start/)
})

// the live case: told "run the eval as a job", #6001's agent looked for a GitHub workflow to dispatch and gave up
test('the note says a job is Concierge running the command, not a CI workflow, and never "you run it and paste"', async () => {
  const { WATCH_NOTE } = await import('./watch.ts')
  assert.match(WATCH_NOTE, /not a CI workflow/)
  assert.match(WATCH_NOTE, /"run": "<the exact shell command/)
  assert.match(WATCH_NOTE, /run it as a job/)
  assert.match(WATCH_NOTE, /job step in your next moves/)
  assert.match(WATCH_NOTE, /Never offer me "you run it and paste the result"/)
})

test("a watch that can't hold ends at once, its agent woken, not left to run out its hours", async () => {
  const all: Record<string, Watch> = {}
  const [w] = addWatches(all, 'k', 'o/r', [{ check: 'until CI is green on #1', then: 'go on' }])
  const woke: string[] = []
  await tickWatches(
    all,
    async () => ({ ok: false, out: 'conflict', blocked: true }),
    (x, met, blocked) => {
      woke.push(`${x.id}:${met}:${blocked}`)
      return true
    },
  )
  assert.deepEqual(woke, [`${w.id}:false:true`])
  assert.equal(all[w.id], undefined)
})

const held = async (w: Watch) => {
  for (let i = 0; i < 80; i++) {
    if ((await jobCheck(w.check)).ok) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail('the job never ended')
}
const jobIn = async (run: string) => {
  const d = await mkdtemp(join(tmpdir(), 'job-env-')),
    tool = join(d, 'wt')
  await writeFile(tool, `#!/bin/sh\necho ${d}\n`)
  await chmod(tool, 0o755)
  const [w] = addWatches({}, 'o/r#1', 'o/r', [{ check: '', then: 'x', run }])
  await startJob(w, d, 'origin/b', tool, join(d, 'logs'))
  assert.equal(w.job!.error, undefined)
  await held(w)
  return readFile(w.job!.log!, 'utf8')
}

test('in every mode a job and a check get the environment of a run: no key a run that may not publish is not given', async () => {
  const s = state.settings as { publish?: boolean; publishGate?: boolean }
  const before = { ...s }
  process.env.LINEAR_API_KEY = 'a-write-key'
  process.env.RUN_SEES_THIS = 'plain'
  try {
    s.publish = false
    delete s.publishGate
    const print = 'echo "key=[$LINEAR_API_KEY] seen=[$RUN_SEES_THIS] publish=[$CONCIERGE_PUBLISH]"'
    assert.match(await jobIn(print), /key=\[\] seen=\[plain\] publish=\[0\]/)
    assert.equal((await runCheck(print, undefined)).out, 'key=[] seen=[plain] publish=[0]')
    for (const mode of ['log', 'enforce'] as const)
      await inMode(mode, async () => {
        assert.match(await jobIn(print), /key=\[\] seen=\[plain\] publish=\[0\]/)
        assert.equal((await runCheck(print, undefined)).out, 'key=[] seen=[plain] publish=[0]')
      })
    s.publish = true // a run that may publish has the key, and so has what it asks for
    assert.match(await jobIn(print), /key=\[a-write-key\] seen=\[plain\] publish=\[1\]/)
  } finally {
    Object.assign(s, { publish: before.publish, publishGate: before.publishGate })
    delete process.env.LINEAR_API_KEY
    delete process.env.RUN_SEES_THIS
  }
})

/** Run `f` in a sandbox mode, with a sandbox that only notes what it was given to wrap. */
async function inMode(mode: 'log' | 'enforce', f: (wrapped: Wrapped[]) => Promise<void>) {
  const wrapped: Wrapped[] = [],
    load = deps.load,
    before = config.sandbox
  deps.load = async () =>
    ({
      async initialize() {},
      registerCommandNetworkLists() {},
      unregisterCommandNetworkLists() {},
      async wrapWithSandboxArgv(command: string, _sh: unknown, custom: { filesystem: Wrapped['filesystem'] }) {
        wrapped.push({ command, filesystem: custom.filesystem })
        return { argv: ['/bin/sh', '-c', command], env: {} }
      },
    }) as never
  config.sandbox = mode
  resetSandboxForTest()
  try {
    await f(wrapped)
  } finally {
    deps.load = load
    config.sandbox = before
    resetSandboxForTest()
  }
}
type Wrapped = { command: string; filesystem: { denyRead: string[]; allowWrite: string[] } }

test("log: a job and a check start outside the sandbox, with this machine's network", async () => {
  const server = createServer((s) => s.end('from this machine\n')).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const ask = `'${process.execPath}' -e 'require("net").connect(${port}, "127.0.0.1").pipe(process.stdout)'`
  try {
    await inMode('log', async (wrapped) => {
      assert.equal(await jobIn(ask), 'from this machine\n') // nothing of the sandbox's in its log either
      assert.deepEqual(await runCheck(ask, undefined), { ok: true, out: 'from this machine' })
      assert.equal(wrapped.length, 0)
    })
  } finally {
    server.close()
  }
})

test('enforce: a job and a check start inside the sandbox, confined; the check on a job itself does not', () =>
  inMode('enforce', async (wrapped) => {
    assert.match(await jobIn('echo inside'), /^inside$/m)
    assert.equal(wrapped.length, 1)
    assert.match(wrapped[0].command, /echo inside/)
    assert.ok(wrapped[0].filesystem.denyRead.some((p) => p.endsWith('secrets.json')))
    assert.ok(!wrapped[0].filesystem.allowWrite.some((p) => p.endsWith('/logs'))) // its log is written for it
    assert.deepEqual(await runCheck('echo checked', undefined), { ok: true, out: 'checked' })
    assert.equal(wrapped.length, 2)
  }))
