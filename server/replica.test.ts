// Two machines in two processes, each with its own state folder, over the real worker link: the follower ends up with
// the holder's state (changes and deletions), its files (whole, and a log that grew), and never a sign-in.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const { StateDb } = await import('./db.ts')
const here = new URL('.', import.meta.url).pathname
const started = new Set<ChildProcess>()
after(() => started.forEach((p) => p.kill('SIGKILL'))) // (one still there would keep this file from ending)
type Machine = {
  p: ChildProcess
  root: string
  state: string
  config: string
  said: string[] // what it printed besides its answers
  ask: () => Promise<any>
  set: (key: string, value: unknown, map?: 'prs' | 'fixes') => void
  copy: () => Promise<string> // today's copy of its state, as the server keeps one a day: the file it made
}

function machine(
  name: string,
  port: number,
  peerPort: number,
  peer: string,
  token: string,
  holderFile?: string,
  env: Record<string, string> = {},
  root = mkdtempSync(join(tmpdir(), `rd-replica-${name}-`)), // (given: a machine started again on the folders it had)
): Promise<Machine> {
  // a fixed port stays under the numbers a system hands out by itself (Linux from 32768, macOS from 49152): above
  // them another connection can hold the port, the machine then listens nowhere and the other one waits for nothing
  assert.ok(port < 32768 && peerPort < 32768, `a test machine's port is under 32768 (${port}, ${peerPort})`)
  const state = join(root, 'state', 'concierge'),
    config = join(root, 'config', 'concierge')
  mkdirSync(join(state, 'hosts'), { recursive: true })
  mkdirSync(config, { recursive: true })
  writeFileSync(join(state, 'worker-token'), token + '\n')
  writeFileSync(
    join(state, 'hosts', `${peer}.json`),
    JSON.stringify({ worker: `http://127.0.0.1:${peerPort}`, active: peer === 'win' }),
  ) // win holds the lease (HOLDER)
  const p = spawn(process.execPath, [join(here, 'testdata', 'replica-machine.ts')], {
    env: {
      ...process.env,
      XDG_STATE_HOME: join(root, 'state'),
      XDG_CONFIG_HOME: join(root, 'config'),
      HOME: root,
      CONCIERGE_FLEET: join(here, 'testdata', 'fleet-test.mjs'),
      DECK_NAME: name,
      HOLDER: 'win',
      ...(holderFile && { HOLDER_FILE: holderFile }),
      DECK_WORKER_PORT: String(port),
      DECK_WORKER_HOST: '127.0.0.1',
      DECK_REPLICA_MS: '200',
      DECK_REPLICA_FILES_MS: '400',
      LINEAR_API_KEY: '',
      GITHUB_TOKEN: '',
      ...env,
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  started.add(p)
  p.once('exit', () => started.delete(p))
  let out = '',
    waiters: ((v: any) => void)[] = []
  const said: string[] = []
  p.stdout!.setEncoding('utf8')
  p.stdout!.on('data', (c: string) => {
    out += c
    let i
    while ((i = out.indexOf('\n')) >= 0) {
      const l = out.slice(0, i)
      out = out.slice(i + 1)
      if (l.startsWith('{')) waiters.shift()?.(JSON.parse(l))
      else said.push(l)
    }
  })
  const next = () => new Promise<any>((ok) => waiters.push(ok))
  return next().then(() => ({
    p,
    root,
    state,
    config,
    said,
    ask: () => {
      const n = next()
      p.stdin!.write(JSON.stringify({ op: 'status' }) + '\n')
      return n
    },
    set: (key: string, value: unknown, map?: 'prs' | 'fixes') =>
      p.stdin!.write(JSON.stringify({ op: 'set', key, value, map }) + '\n'),
    copy: () => {
      const n = next()
      p.stdin!.write(JSON.stringify({ op: 'copy' }) + '\n')
      return n.then((r) => r.copy)
    },
  }))
}
/** Its database damaged while it is stopped: its next start sets it aside for the newest daily copy (store.ts fromCopy). */
function damage(m: Machine, name: string) {
  for (const ext of ['-wal', '-shm']) rmSync(join(m.state, `state.${name}.db${ext}`), { force: true })
  writeFileSync(join(m.state, `state.${name}.db`), 'not a database: '.repeat(64))
}
/** Its state file as it is while it is stopped, to put back later: what a disk that lost the last writes has. */
function fileOf(m: Machine, name: string) {
  const file = join(m.state, `state.${name}.db`)
  const d = new DatabaseSync(file)
  d.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  d.close()
  const was = readFileSync(file)
  return () => {
    for (const ext of ['-wal', '-shm']) rmSync(file + ext, { force: true })
    writeFileSync(file, was)
  }
}
const kv = (m: Machine, name: string, k: string) => {
  const d = new DatabaseSync(join(m.state, `state.${name}.db`), { readOnly: true })
  try {
    return (d.prepare('SELECT v FROM kv WHERE k = ?').get(k) as { v: string } | undefined)?.v
  } finally {
    d.close()
  }
}
/** The PRs' titles in each copy it kept of a state it replaced whole. */
const kept = (m: Machine) =>
  readdirSync(join(m.state, 'snapshots'))
    .filter((f) => f.startsWith('before-replace.') && f.endsWith('.db')) // (not one still being made)
    .map((f) => {
      const d = new DatabaseSync(join(m.state, 'snapshots', f), { readOnly: true })
      try {
        const rows = d.prepare("SELECT key, value FROM entries WHERE key LIKE 'prs/%'").all() as Record<
          string,
          string
        >[]
        return Object.fromEntries(rows.map((r) => [r.key.slice(4), JSON.parse(r.value).title]))
      } finally {
        d.close()
      }
    })
/** Stopped, and gone: one that doesn't end within five seconds of being asked is ended, and that is said. */
const stopped = (m: Machine) =>
  new Promise<void>((ok) => {
    const hard = setTimeout(() => {
      console.warn(`machine ${m.p.pid} did not end when asked: killed`)
      m.p.kill('SIGKILL')
    }, 5_000)
    m.p.once('exit', () => {
      clearTimeout(hard)
      ok()
    })
    m.p.kill()
  })
const until = async (f: () => Promise<boolean>, ms = 15_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('timed out')
}

test("the follower takes the holder's state and files over the machines' link", { timeout: 60_000 }, async () => {
  const token = 'k'.repeat(64)
  const win = await machine('win', 27811, 27812, 'mac', token)
  const mac = await machine('mac', 27812, 27811, 'win', token)
  try {
    const set = (key: string, value: unknown) => win.p.stdin!.write(JSON.stringify({ op: 'set', key, value }) + '\n')
    set('o/r#1', { title: 'one' })
    set('o/r#2', { title: 'two' })
    await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'two')
    // a change and a deletion follow as changes, not the whole state
    set('o/r#1', { title: 'one, edited' })
    win.p.stdin!.write(JSON.stringify({ op: 'del', key: 'o/r#2' }) + '\n')
    await until(async () => {
      const s = await mac.ask()
      return s.prs['o/r#1']?.title === 'one, edited' && !s.prs['o/r#2']
    })
    const st = (await mac.ask()).status
    assert.equal(st.following, 'win')
    assert.equal(st.applied, st.sourceHead)

    // files: a log comes whole, then only what it grew by; a sign-in never travels; a checkout never does
    mkdirSync(join(win.state, 'logs'), { recursive: true })
    writeFileSync(join(win.state, 'logs', 'run.jsonl'), '{"a":1}\n')
    mkdirSync(join(win.config, 'accounts', 'x', 'claude'), { recursive: true })
    writeFileSync(join(win.config, 'accounts', 'x', 'claude', '.credentials.json'), 'secret')
    writeFileSync(join(win.config, 'config.json'), '{"port":1}')
    mkdirSync(join(win.config, 'accounts', 'g', 'gemini', '.gemini'), { recursive: true })
    writeFileSync(join(win.config, 'accounts', 'g', 'gemini', '.gemini', 'oauth_creds.json'), '{"refresh_token":"r"}')
    mkdirSync(join(win.state, 'revise', '9', 'wt', '.git'), { recursive: true })
    writeFileSync(join(win.state, 'revise', '9', 'notes.md'), 'notes')
    mkdirSync(join(win.state, 'revise', '9', 'checkout'), { recursive: true })
    writeFileSync(join(win.state, 'revise', '9', 'checkout', '.git'), 'gitdir: x')
    writeFileSync(join(win.state, 'revise', '9', 'checkout', 'big.ts'), 'x')
    // a folder linked in (an account's skills, pointing at that machine's own): never followed, never copied
    const { symlinkSync } = await import('node:fs')
    mkdirSync(join(win.config, 'elsewhere', 'skill-x'), { recursive: true })
    writeFileSync(join(win.config, 'elsewhere', 'skill-x', 'SKILL.md'), 'x')
    mkdirSync(join(win.config, 'accounts', 'x', 'claude'), { recursive: true })
    symlinkSync(join(win.config, 'elsewhere'), join(win.config, 'accounts', 'x', 'claude', 'skills'))
    await until(
      async () =>
        existsSync(join(mac.state, 'logs', 'run.jsonl')) &&
        existsSync(join(mac.config, 'config.json')) &&
        existsSync(join(mac.state, 'revise', '9', 'notes.md')),
    )
    appendFileSync(join(win.state, 'logs', 'run.jsonl'), '{"a":2}\n')
    await until(async () => readFileSync(join(mac.state, 'logs', 'run.jsonl'), 'utf8') === '{"a":1}\n{"a":2}\n')
    // notes that were edited and got longer are not a log that grew: they come whole, never as their end after the old text
    const notes = '# What was found\nnotes\nand one more line\n'
    writeFileSync(join(win.state, 'revise', '9', 'notes.md'), notes)
    await until(async () => statSync(join(mac.state, 'revise', '9', 'notes.md')).size === notes.length)
    assert.equal(readFileSync(join(mac.state, 'revise', '9', 'notes.md'), 'utf8'), notes)
    assert.ok(
      !existsSync(join(mac.config, 'accounts', 'x', 'claude', '.credentials.json')),
      'a sign-in stays on its machine',
    )
    assert.ok(!existsSync(join(mac.state, 'revise', '9', 'checkout', 'big.ts')), 'a checkout stays on its machine')
    assert.ok(
      !existsSync(join(mac.config, 'accounts', 'g', 'gemini', '.gemini', 'oauth_creds.json')),
      "a Google sign-in stays on its machine too: each machine's CLI makes its own",
    )
    assert.ok(
      !existsSync(join(mac.config, 'accounts', 'x', 'claude', 'skills')),
      'a linked folder stays on its machine',
    )
    // and back: a file the follower's agents wrote reaches the holder
    mkdirSync(join(mac.state, 'review-pr'), { recursive: true })
    writeFileSync(join(mac.state, 'review-pr', 'o-r-3.json'), '{"findings":[]}')
    await until(async () => existsSync(join(win.state, 'review-pr', 'o-r-3.json')))
  } finally {
    win.p.kill()
    mac.p.kill()
  }
})

test(
  'the lease moves: the new holder goes on from the same state, and the old one follows it',
  { timeout: 60_000 },
  async () => {
    const token = 'h'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    const win = await machine('win', 27821, 27822, 'mac', token, lease)
    const mac = await machine('mac', 27822, 27821, 'win', token, lease)
    try {
      win.set('o/r#1', { title: 'from win' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'from win')
      // Windows goes to sleep: the Mac takes the lease, changes things, and Windows (back, now following) gets them
      writeFileSync(lease, 'mac')
      mac.set('o/r#1', { title: 'edited on mac' })
      mac.set('o/r#4', { title: 'new on mac' })
      await until(async () => {
        const s = await win.ask()
        return s.prs['o/r#1']?.title === 'edited on mac' && s.prs['o/r#4']?.title === 'new on mac'
      })
      const st = (await win.ask()).status
      assert.equal(st.following, 'mac')
      assert.ok(st.caughtUp || st.applied === st.sourceHead)
      // and back to Windows: nothing lost either way
      writeFileSync(lease, 'win')
      win.set('o/r#5', { title: 'win again' })
      await until(async () => {
        const s = await mac.ask()
        return s.prs['o/r#5']?.title === 'win again' && s.prs['o/r#4']?.title === 'new on mac'
      })
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test("the agents' conversations travel by the folder each run worked in: clones and Concierge's own worktrees, nothing else", async () => {
  const { sessionDir } = await import('./agentHome.ts')
  const { STATE_DIR } = await import('./paths.ts')
  const p = sessionDir(STATE_DIR)
  assert.ok(`${p}-wt-5200`.startsWith(p)) // a worktree in Concierge's state folder is one of its runs
  assert.ok(!'-Users-me-somewhere-else'.startsWith(p))
})

test('the settings come only from the machine running Concierge, as it has them', async () => {
  const { takes } = await import('./replica.ts')
  const old = { size: 10, mtimeMs: 1 },
    fresh = { size: 2, mtimeMs: 9 }
  assert.equal(takes('config:config.json', { active: false }, fresh, old, false), false) // a new machine's own, newer: not taken
  assert.equal(takes('config:config.json', { active: false }, fresh, old, true), false) // the holder takes none
  assert.equal(takes('config:config.json', { active: true }, old, fresh, false), true) // the holder's, even older: taken
  assert.equal(takes('config:config.json', { active: true }, old, old, false), false) // the same: nothing to do
  assert.equal(takes('state:logs/a.log', { active: false }, fresh, old, true), true) // the rest: newest wins
})

test('a file kept on a disk that drops the milliseconds is the file it was taken from', async () => {
  const { newer, takes } = await import('./replica.ts')
  const there = { size: 10, mtimeMs: 1_766_800_000_123 },
    kept = { size: 10, mtimeMs: 1_766_800_000_000 } // the same file, where only whole seconds are kept
  const settings = (a: typeof there, b: typeof there) => takes('config:config.json', { active: true }, a, b, false)
  assert.equal(settings(there, kept), false)
  assert.equal(newer(there, kept), false)
  assert.equal(settings(there, { size: 10, mtimeMs: there.mtimeMs - 1 }), false) // setting a time may round its last millisecond away
  // what did change is still taken: another size, a later second, and other milliseconds where both sides keep them
  assert.equal(settings({ size: 11, mtimeMs: there.mtimeMs }, kept), true)
  assert.equal(settings({ size: 10, mtimeMs: there.mtimeMs + 1000 }, kept), true)
  assert.equal(settings(there, { size: 10, mtimeMs: there.mtimeMs - 100 }), true)
  assert.equal(newer({ size: 10, mtimeMs: there.mtimeMs + 1000 }, kept), true)
})

test(
  'a standby whose disk keeps whole seconds takes the settings once, and settings saved again as they were change nothing there',
  { timeout: 60_000 },
  async () => {
    const token = 's'.repeat(64)
    const win = await machine('win', 27831, 27832, 'mac', token)
    // mac's disk drops the milliseconds, and its full pull stays away (once through, it ends the settings' own pull)
    const mac = await machine('mac', 27832, 27831, 'win', token, undefined, {
      WHOLE_SECONDS: '1',
      DECK_REPLICA_SETTINGS_MS: '100',
      DECK_REPLICA_FILES_MS: '600000',
    })
    try {
      const theirs = join(win.config, 'config.json'),
        ours = join(mac.config, 'config.json')
      const took = () => mac.said.filter((l) => l.includes("took the settings' config.json")).length
      writeFileSync(theirs, '{"port":1}')
      utimesSync(theirs, new Date(1_766_800_000_123), new Date(1_766_800_000_123))
      await until(async () => existsSync(ours))
      const ino = statSync(ours).ino
      await new Promise((r) => setTimeout(r, 1000)) // ten more turns of the settings' pull
      assert.equal(statSync(ours).ino, ino, 'the same file to the second: not taken again')
      assert.equal(took(), 1)
      // saved again as they were (a later date, the same bytes): the date is taken, the file stays, nothing is read again
      utimesSync(theirs, new Date(1_766_800_009_456), new Date(1_766_800_009_456))
      await until(async () => statSync(ours).mtimeMs === 1_766_800_009_000)
      assert.equal(statSync(ours).ino, ino)
      assert.equal(took(), 1)
      // and settings that did change still come
      writeFileSync(theirs, '{"port":2}')
      await until(async () => readFileSync(ours, 'utf8') === '{"port":2}' && took() === 2)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine that starts from an older copy of its state takes the newest back from its follower, which keeps what it had',
  { timeout: 60_000 },
  async () => {
    const token = 'c'.repeat(64)
    let win = await machine('win', 27841, 27842, 'mac', token)
    const mac = await machine('mac', 27842, 27841, 'win', token)
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      const copy = await win.copy()
      win.set('o/r#1', { title: 'today: approved' })
      win.set('o/r#2', { title: 'a fix taken today' })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'a fix taken today')
      // win stops, and at its next start yesterday's copy stands where its database was (what store.ts does with one
      // that can't be opened). Twice: the second time its followers know it as the database that took its state back
      for (const _ of [1, 2]) {
        await stopped(win)
        for (const ext of ['', '-wal', '-shm']) rmSync(join(win.state, `state.win.db${ext}`), { force: true })
        copyFileSync(copy, join(win.state, 'state.win.db'))
        win = await machine('win', 27841, 27842, 'mac', token, undefined, {}, win.root)
        await until(async () => {
          assert.equal((await mac.ask()).prs['o/r#1']?.title, 'today: approved', 'the follower keeps the newer state')
          const s = await win.ask()
          return s.prs['o/r#1']?.title === 'today: approved' && s.prs['o/r#2']?.title === 'a fix taken today'
        })
        // mac compared its whole state with win's again: in step, on win's new log
        await until(async () => (await mac.ask()).status.caughtUp)
      }
      // said where you look, and what win started from is kept
      assert.match((await win.ask()).said.join(' '), /older copy of its state.*mac/)
      assert.ok(readdirSync(join(win.state, 'snapshots')).some((f) => f.startsWith('before-replace.')))
      // and they go on in step: what win does next reaches mac
      win.set('o/r#3', { title: 'after' })
      await until(async () => (await mac.ask()).prs['o/r#3']?.title === 'after')
      const st = (await mac.ask()).status
      assert.equal(st.stateError, undefined)
      assert.equal(st.applied, st.sourceHead)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a follower does not take a state older than its own from a machine on the version before, and says why',
  { timeout: 60_000 },
  async () => {
    const token = 'o'.repeat(64)
    const win = await machine('win', 27851, 27852, 'mac', token)
    const mac = await machine('mac', 27852, 27851, 'win', token)
    const old = createServer((req, res) => {
      // win on the version before, started from an older copy: asked from further on than its change log goes, it
      // answers with its whole state
      const state = req.url === '/x/replica'
      res.writeHead(state ? 200 : 404, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify(
          state
            ? { epoch, head: 0, upto: 0, full: [['prs/o/r#1', JSON.stringify({ title: 'yesterday' })]] }
            : { error: 'unknown' },
        ),
      )
    })
    let epoch = ''
    try {
      win.set('o/r#1', { title: 'today' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'today')
      const asked = await fetch('http://127.0.0.1:27851/x/replica', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: '{}',
      })
      epoch = ((await asked.json()) as { epoch: string }).epoch
      await stopped(win)
      old.listen(27851, '127.0.0.1')
      await until(async () => {
        const s = await mac.ask()
        assert.equal(s.prs['o/r#1']?.title, 'today', 'the older state is not taken')
        return /older/.test(s.status.stateError ?? '')
      })
    } finally {
      old.close()
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'two machines that each saved what the other never took are found out: the follower takes the whole state, says so, and keeps what it had',
  { timeout: 60_000 },
  async () => {
    const token = 'd'.repeat(64),
      dir = mkdtempSync(join(tmpdir(), 'rd-lease-')),
      [winSees, macSees] = [join(dir, 'win'), join(dir, 'mac')] // who holds the lease, as each machine sees it
    const lease = (holder: string, files = [winSees, macSees]) => files.forEach((f) => writeFileSync(f, holder))
    lease('win')
    const win = await machine('win', 27861, 27862, 'mac', token, winSees)
    const mac = await machine('mac', 27862, 27861, 'win', token, macSees)
    const has = async (m: Machine, key: string) => until(async () => !!(await m.ask()).prs[key])
    try {
      // each has followed the other once: from here they go on by changes, never by a whole copy
      win.set('o/r#1', { title: 'from win' })
      await has(mac, 'o/r#1')
      lease('mac')
      mac.set('o/r#2', { title: 'from mac' })
      await has(win, 'o/r#2')
      lease('win')
      win.set('o/r#3', { title: 'win again' })
      await has(mac, 'o/r#3')
      // mac takes over while win, cut off, still runs: win saves a change no machine ever takes
      lease('mac', [macSees])
      win.set('o/r#4', { title: 'saved on win after mac took over' })
      mac.set('o/r#5', { title: 'from mac, the holder' })
      await has(win, 'o/r#4')
      // win sees who holds, and follows mac from the last change it has of it: in step by the numbers
      lease('mac', [winSees])
      await has(win, 'o/r#5')
      await until(async () => !(await win.ask()).prs['o/r#4'])
      const s = await win.ask()
      assert.deepEqual(s.prs, (await mac.ask()).prs)
      assert.match(s.said.join(' '), /win held work mac had never taken \(its own\).*2 of its entries differed/)
      const was = kept(win).at(-1)! // (as it was before anything of mac's was written)
      assert.deepEqual([was['o/r#4'], was['o/r#5']], ['saved on win after mac took over', undefined])
      await until(async () => (await win.ask()).status.caughtUp)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine that worked on from an older copy while its follower was off replaces nothing on it: each keeps its state, it is said once, and the one you go on with is taken whole',
  { timeout: 60_000 },
  async () => {
    const token = 'f'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder'),
      quick = { DECK_COPY_WAIT_MS: '600' }
    writeFileSync(lease, 'win')
    let win = await machine('win', 27871, 27872, 'mac', token, lease)
    let mac = await machine('mac', 27872, 27871, 'win', token, lease)
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      await win.copy()
      win.set('o/r#1', { title: 'today: approved' })
      win.set('o/r#2', { title: 'a fix taken today' })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'a fix taken today')
      await stopped(mac)
      await stopped(win)
      damage(win, 'win')
      win = await machine('win', 27871, 27872, 'mac', token, lease, quick, win.root)
      // mac is off: win holds its runs a while for its word, then works on from the copy
      assert.equal((await win.ask()).held, true)
      await until(async () => !(await win.ask()).held)
      // well past the last change mac had of it
      for (let i = 0; i < 12; i++) win.set('o/r#3', { title: `done since, ${i}` })
      await until(async () => (await win.ask()).prs['o/r#3']?.title === 'done since, 11')
      mac = await machine('mac', 27872, 27871, 'win', token, lease, quick, mac.root)
      await until(async () => /each keeps its own/i.test((await mac.ask()).status.stateError ?? ''))
      await new Promise((r) => setTimeout(r, 800)) // some more turns: it stays so
      const [w, m] = [await win.ask(), await mac.ask()]
      assert.equal(m.prs['o/r#2']?.title, 'a fix taken today', 'what only mac still has stays')
      assert.equal(m.prs['o/r#3'], undefined)
      assert.equal(w.prs['o/r#3']?.title, 'done since, 11', 'and what win did since stays')
      assert.equal(w.prs['o/r#2'], undefined)
      assert.equal(w.said.filter((t: string) => /is not in it is still on mac/.test(t)).length, 1)
      assert.match(w.said.join(' '), /state\.win\.db\.\d{4}-\d\d-\d\d\.db/) // the copy it started from
      // a follower on the version before says no name, and is sent nothing either
      const asked = await fetch('http://127.0.0.1:27871/x/replica', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          since: Number(kv(mac, 'mac', 'applied:win')),
          epoch: kv(mac, 'mac', 'epoch:win'),
        }),
      })
      assert.ok(!asked.ok)
      // you go on with mac's: it takes over, and win takes its state whole, keeping what it had
      await stopped(win)
      writeFileSync(lease, 'mac')
      win = await machine('win', 27871, 27872, 'mac', token, lease, quick, win.root)
      await until(async () => {
        const s = await win.ask()
        return (
          s.prs['o/r#2']?.title === 'a fix taken today' && !s.prs['o/r#3'] && s.status.applied === s.status.sourceHead
        )
      })
      assert.ok(kept(win).some((s) => s['o/r#3'] === 'done since, 11' && s['o/r#1'] === 'yesterday'))
      // and they are two machines on one state again, whichever holds it
      writeFileSync(lease, 'win')
      win.set('o/r#4', { title: 'together again' })
      await until(async () => (await mac.ask()).prs['o/r#4']?.title === 'together again')
      assert.equal((await mac.ask()).prs['o/r#2']?.title, 'a fix taken today')
      assert.equal((await mac.ask()).status.stateError, undefined)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine that starts from a copy newer than what its follower has does not go back to it: the follower catches up',
  { timeout: 60_000 },
  async () => {
    const token = 'n'.repeat(64)
    let win = await machine('win', 27881, 27882, 'mac', token)
    let mac = await machine('mac', 27882, 27881, 'win', token)
    try {
      win.set('o/r#1', { title: 'last week' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'last week')
      await stopped(mac)
      win.set('o/r#1', { title: 'yesterday' })
      await win.copy()
      await stopped(win)
      damage(win, 'win')
      mac = await machine('mac', 27882, 27881, 'win', token, undefined, {}, mac.root)
      win = await machine('win', 27881, 27882, 'mac', token, undefined, {}, win.root)
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      const s = await win.ask()
      assert.equal(s.prs['o/r#1']?.title, 'yesterday')
      assert.equal(s.held, false) // mac answered: nothing to wait for
      assert.deepEqual(s.said, [])
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine whose last changes were lost with the power, no copy started from, takes them back from its follower, and never sends it the older state',
  { timeout: 60_000 },
  async () => {
    const token = 'p'.repeat(64)
    let win = await machine('win', 27891, 27892, 'mac', token)
    const mac = await machine('mac', 27892, 27891, 'win', token)
    try {
      win.set('o/r#1', { title: 'on the disk' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'on the disk')
      await stopped(win)
      const putBack = fileOf(win, 'win')
      win = await machine('win', 27891, 27892, 'mac', token, undefined, {}, win.root)
      for (let i = 0; i < 20; i++) win.set('o/r#2', { title: `approved, ${i}` })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'approved, 19')
      await stopped(win)
      putBack() // (its log is not empty: it only stops earlier)
      win = await machine('win', 27891, 27892, 'mac', token, undefined, {}, win.root)
      await until(async () => (await win.ask()).prs['o/r#2']?.title === 'approved, 19')
      // win's log grows past all mac ever had of it
      for (let i = 0; i < 40; i++) win.set('o/r#3', { title: `since, ${i}` })
      await until(async () => {
        const s = await mac.ask()
        assert.equal(s.prs['o/r#2']?.title, 'approved, 19')
        return s.prs['o/r#3']?.title === 'since, 39' && s.status.caughtUp
      })
      const s = await win.ask()
      assert.equal(s.held, false)
      assert.match(s.said.join(' '), /lost the last changes of its state.*took mac's back/)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine started twice from a copy before it wrote anything still takes the newest state back',
  { timeout: 60_000 },
  async () => {
    const token = 't'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    let win = await machine('win', 27901, 27902, 'mac', token, lease)
    const mac = await machine('mac', 27902, 27901, 'win', token, lease)
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      await win.copy()
      win.set('o/r#1', { title: 'today' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'today')
      await stopped(win)
      damage(win, 'win')
      // it starts before it has the lease, and is started again when it gets it: nothing is written in between
      writeFileSync(lease, '')
      win = await machine('win', 27901, 27902, 'mac', token, lease, {}, win.root)
      await stopped(win)
      writeFileSync(lease, 'win')
      win = await machine('win', 27901, 27902, 'mac', token, lease, {}, win.root)
      assert.equal(kv(win, 'win', 'epoch')!.split('/').length, 4) // (two forks: both starts were on the copy)
      await until(async () => (await win.ask()).prs['o/r#1']?.title === 'today')
      assert.equal((await mac.ask()).prs['o/r#1']?.title, 'today')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine on a copy from before its log had an identity: a heartbeat file that can not be read holds it no longer than the wait, and the follower keeps the newer state',
  { timeout: 60_000 },
  async () => {
    const token = 'b'.repeat(64),
      quick = { DECK_COPY_WAIT_MS: '600' }
    let win = await machine('win', 27911, 27912, 'mac', token)
    win.set('o/r#1', { title: 'yesterday' })
    // (made by the version before, where a database had no identity until its first follower)
    const copy = new DatabaseSync(await win.copy())
    copy.exec("DELETE FROM kv WHERE k = 'epoch'")
    copy.close()
    win.set('o/r#1', { title: 'today' })
    let mac = await machine('mac', 27912, 27911, 'win', token)
    try {
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'today')
      await stopped(mac)
      await stopped(win)
      damage(win, 'win')
      writeFileSync(join(win.state, 'hosts', 'old.json'), '{"worker": "http')
      win = await machine('win', 27911, 27912, 'mac', token, undefined, quick, win.root)
      await until(async () => !(await win.ask()).held)
      mac = await machine('mac', 27912, 27911, 'win', token, undefined, {}, mac.root)
      await until(async () => {
        const s = await mac.ask()
        assert.equal(s.prs['o/r#1']?.title, 'today')
        return /each keeps its own/i.test(s.status.stateError ?? '')
      })
      assert.match((await win.ask()).said.join(' '), /is still on mac/)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  "what a machine did on an older copy stays among the kept copies, though the pages after the other's state never come",
  { timeout: 60_000 },
  async () => {
    const token = 'g'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    let win = await machine('win', 27921, 27922, 'mac', token, lease)
    let later = 0
    // mac, running Concierge: its state comes, and what should follow it never does
    const mac = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const whole = req.url === '/x/replica' && !JSON.parse(body).since // (sent in one answer: the version before)
        if (req.url === '/x/replica' && !whole) later++
        res.writeHead(whole ? 200 : 500, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify(
            whole
              ? {
                  epoch: 'mac',
                  head: 9,
                  upto: 9,
                  full: [['prs/o/r#1', JSON.stringify({ title: 'on mac' })]],
                  jobsMore: true,
                }
              : { error: 'cut' },
          ),
        )
      })
    })
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await win.copy()
      await stopped(win)
      damage(win, 'win')
      win = await machine('win', 27921, 27922, 'mac', token, lease, { DECK_COPY_WAIT_MS: '600' }, win.root)
      await until(async () => !(await win.ask()).held)
      win.set('o/r#2', { title: 'done on the copy' })
      await until(async () => (await win.ask()).prs['o/r#2'])
      mac.listen(27922, '127.0.0.1')
      writeFileSync(lease, 'mac')
      await until(async () => (await win.ask()).prs['o/r#1']?.title === 'on mac')
      await until(async () => later >= 5 || kept(win).length >= 3)
      assert.ok(kept(win).some((s) => s['o/r#2'] === 'done on the copy'))
      assert.equal(kept(win).length, 1)
    } finally {
      mac.close()
      win.p.kill()
    }
  },
)

test(
  'changes lost with the power are marked though the follower asks before this machine knows it holds the lease: its first save does not hide them',
  { timeout: 60_000 },
  async () => {
    const token = 'w'.repeat(64),
      dir = mkdtempSync(join(tmpdir(), 'rd-lease-')),
      [winSees, macSees] = [join(dir, 'win'), join(dir, 'mac')] // who holds the lease, as each machine sees it
    for (const f of [winSees, macSees]) writeFileSync(f, 'win')
    let win = await machine('win', 27931, 27932, 'mac', token, winSees)
    const mac = await machine('mac', 27932, 27931, 'win', token, macSees)
    try {
      win.set('o/r#1', { title: 'on the disk' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'on the disk')
      await stopped(win)
      const putBack = fileOf(win, 'win')
      win = await machine('win', 27931, 27932, 'mac', token, winSees, {}, win.root)
      for (let i = 0; i < 10; i++) win.set('o/r#2', { title: `approved, ${i}` })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'approved, 9')
      await stopped(win)
      putBack()
      writeFileSync(winSees, '')
      win = await machine('win', 27931, 27932, 'mac', token, winSees, {}, win.root)
      await until(async () => /older/.test((await mac.ask()).status.stateError ?? ''))
      // what changed meanwhile is written at once when it may be: more than mac was ahead by
      for (let i = 0; i < 40; i++) win.set(`o/r#${100 + i}`, { title: 'read again' })
      await win.ask()
      writeFileSync(winSees, 'win')
      win.set('o/r#3', { title: 'the first save' })
      await until(async () => {
        assert.equal((await mac.ask()).prs['o/r#2']?.title, 'approved, 9')
        return (await win.ask()).prs['o/r#2']?.title === 'approved, 9'
      })
      await until(async () => (await mac.ask()).status.caughtUp)
      assert.equal((await mac.ask()).prs['o/r#2']?.title, 'approved, 9')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a follower whose heartbeat file can not be read is waited for, not taken for none: once it can, its newer state is taken back',
  { timeout: 60_000 },
  async () => {
    const token = 'u'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    let win = await machine('win', 27941, 27942, 'mac', token, lease)
    const mac = await machine('mac', 27942, 27941, 'win', token, lease)
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      await win.copy()
      win.set('o/r#1', { title: 'today' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'today')
      await stopped(win)
      damage(win, 'win')
      writeFileSync(lease, '')
      win = await machine('win', 27941, 27942, 'mac', token, lease, {}, win.root)
      const beat = join(win.state, 'hosts', 'mac.json'),
        whole = readFileSync(beat)
      writeFileSync(beat, '')
      writeFileSync(lease, 'win')
      await new Promise((r) => setTimeout(r, 1200)) // several turns
      assert.equal((await win.ask()).held, true)
      writeFileSync(beat, whole) // its next beat
      await until(async () => (await win.ask()).prs['o/r#1']?.title === 'today')
      assert.equal((await mac.ask()).prs['o/r#1']?.title, 'today')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a power loss that took the mark of a state taken back with it heals the same way',
  { timeout: 60_000 },
  async () => {
    const token = 'm'.repeat(64)
    let win = await machine('win', 27951, 27952, 'mac', token)
    const mac = await machine('mac', 27952, 27951, 'win', token)
    try {
      win.set('o/r#1', { title: 'yesterday' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'yesterday')
      const copy = await win.copy()
      win.set('o/r#1', { title: 'today' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'today')
      await stopped(win)
      const putBack = fileOf(win, 'win')
      copyFileSync(copy, join(win.state, 'state.win.db'))
      win = await machine('win', 27951, 27952, 'mac', token, undefined, {}, win.root)
      await until(async () => (await win.ask()).prs['o/r#1']?.title === 'today')
      for (let i = 0; i < 20; i++) win.set('o/r#2', { title: `approved, ${i}` })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'approved, 19')
      await stopped(win)
      putBack() // the file from before the state was taken back
      win = await machine('win', 27951, 27952, 'mac', token, undefined, {}, win.root)
      await until(async () => (await win.ask()).prs['o/r#2']?.title === 'approved, 19')
      await until(async () => (await mac.ask()).status.caughtUp)
      assert.equal((await mac.ask()).prs['o/r#2']?.title, 'approved, 19')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a fix and its patch text reach every machine, whichever version it runs, and the one that takes over has both',
  { timeout: 60_000 },
  async () => {
    const token = 'x'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    const win = await machine('win', 27961, 27962, 'mac', token, lease)
    const mac = await machine('mac', 27962, 27961, 'win', token, lease)
    const fix = (o: object) => ({ id: 'f1', pr: 'o/r#1', commits: ['c1'], subjects: ['s'], state: 'pending', ...o })
    const patch = 'From a\n+ caf\u00e9 \u2192 \n '
    try {
      win.set('f1', fix({ patch }), 'fixes')
      await until(async () => (await mac.ask()).patches.f1 === patch)
      // one on the version before asks without saying what it knows: a fix as it knows them, and nothing it doesn't
      const asked = await fetch('http://127.0.0.1:27961/x/replica', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: '{}',
      })
      const old = (await asked.json()) as { full: [string, string][]; digest?: string }
      const fixes = old.full.filter(([k]) => /^(fixes|patches)/.test(k)).map(([k, v]) => [k, JSON.parse(v)])
      assert.deepEqual(fixes, [['fixes/f1', fix({ patch })]])
      const theirs = new StateDb(':memory:')
      theirs.replace(new Map(old.full))
      assert.equal(old.digest, theirs.digest())
      writeFileSync(lease, 'mac')
      mac.set('o/r#2', { title: 'from mac' })
      await until(async () => (await win.ask()).prs['o/r#2']?.title === 'from mac')
      await until(async () => (await win.ask()).status.caughtUp)
      assert.equal((await mac.ask()).patches.f1, patch)
      assert.equal((await win.ask()).patches.f1, patch)
      assert.deepEqual([...(await mac.ask()).said, ...(await win.ask()).said], [])
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a whole state comes in pages while the machine it comes from goes on working: all of it arrives, and what changed meanwhile too',
  { timeout: 60_000 },
  async () => {
    const token = 'y'.repeat(64)
    const win = await machine('win', 27971, 27972, 'mac', token)
    let mac: Machine | undefined
    const ask = async (path: string, body: object) =>
      (
        await fetch(`http://127.0.0.1:27971/x/${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
        })
      ).json() as Promise<any>
    try {
      for (let i = 0; i < 12; i++) win.set(`o/r#${i}`, { title: `t${i}`, body: 'x'.repeat(700_000) })
      await until(async () => !!(await win.ask()).prs['o/r#11'])
      const first = await ask('replica', { speaks: 2 })
      assert.equal(first.full, undefined)
      const keys: string[] = []
      for (let after = '', n = 0; ; n++) {
        const { part } = await ask('replica-page', { after })
        if (!part.length) {
          assert.ok(n >= 4, `${n} pages`)
          break
        }
        assert.ok(JSON.stringify(part).length < 3_000_000)
        keys.push(...part.map(([k]: [string]) => k))
        after = keys.at(-1)!
      }
      assert.equal(new Set(keys).size, first.count)
      assert.equal(keys.length, first.count)

      const starting = machine('mac', 27972, 27971, 'win', token)
      let n = 0
      const working = setInterval(() => {
        win.set(`o/r#${n % 12}`, { title: `edited ${n}`, body: 'y'.repeat(700_000) })
        if (n === 20) win.p.stdin!.write(JSON.stringify({ op: 'del', key: 'o/r#0' }) + '\n')
        n++
      }, 30)
      mac = await starting
      await until(async () => Object.keys((await mac!.ask()).prs).length > 5)
      clearInterval(working)
      win.p.stdin!.write(JSON.stringify({ op: 'del', key: 'o/r#1' }) + '\n')
      await until(async () => !(await mac!.ask()).prs['o/r#1'] && (await mac!.ask()).status.caughtUp)
      assert.deepEqual((await mac.ask()).prs, (await win.ask()).prs)
      assert.ok(!mac.said.some((l) => /not what it says/.test(l)))
      assert.deepEqual(kept(mac).length <= 1, true) // taken once: in step by the numbers and by what each holds
    } finally {
      win.p.kill()
      mac?.p.kill()
    }
  },
)

test(
  'a machine cut off in the middle of a whole state keeps its own as it was, and takes the other whole the next time',
  { timeout: 60_000 },
  async () => {
    const token = 'z'.repeat(64)
    const pr = (title: string) => JSON.stringify({ title })
    const mac = await machine('mac', 27982, 27981, 'win', token)
    let proc = 'one',
      cut = 0
    // win, whose second page never comes; then it starts again half-way through; then all of it comes
    const win = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const { after, since } = JSON.parse(body)
        const answer = (o: object, code = 200) => {
          res.writeHead(code, { 'content-type': 'application/json' })
          res.end(JSON.stringify(o))
        }
        if (req.url === '/x/replica')
          return answer({ speaks: 2, epoch: 'e', head: 7, upto: 7, proc, ...(since ? { changes: [] } : { count: 2 }) })
        if (req.url !== '/x/replica-page') return answer({ error: 'no' }, 500)
        if (!after) return answer({ epoch: 'e', head: 7, proc, part: [['prs/o/r#1', pr('from win')]] })
        if (after === 'prs/o/r#2') return answer({ epoch: 'e', head: 7, proc, part: [] })
        if (cut++ < 3) return answer({ error: 'cut' }, 500)
        const was = proc
        if (cut < 6) proc = `again ${cut}`
        answer({ epoch: 'e', head: 7, proc: cut < 6 ? proc : was, part: [['prs/o/r#2', pr('also from win')]] })
      })
    })
    try {
      win.listen(27981, '127.0.0.1')
      const seen = new Set<string>()
      await until(async () => {
        const s = await mac.ask()
        if (s.status.stateError) seen.add(s.status.stateError)
        const titles = Object.values(s.prs).map((p: any) => p.title)
        if (!titles.length) return false
        assert.deepEqual(titles.sort(), ['also from win', 'from win'], 'never a part of it')
        return true
      })
      assert.ok(cut >= 6)
      assert.match([...seen].join(' '), /started again/)
    } finally {
      win.close()
      mac.p.kill()
    }
  },
)

/** What win answers a machine that asks for its changes. */
const askWin = async (port: number, token: string, body: object) => {
  const r = await fetch(`http://127.0.0.1:${port}/x/replica`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  return (await r.json()) as any
}

test(
  'a machine that lost its last changes with the power and worked on past them while its follower was off is found out: nothing is replaced, and the one you go on with is taken whole',
  { timeout: 90_000 },
  async () => {
    const token = 'a'.repeat(64),
      lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
    writeFileSync(lease, 'win')
    let win = await machine('win', 27991, 27992, 'mac', token, lease)
    let mac = await machine('mac', 27992, 27991, 'win', token, lease)
    try {
      win.set('o/r#1', { title: 'on the disk' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'on the disk')
      const inStep = { since: Number(kv(mac, 'mac', 'applied:win')), epoch: kv(mac, 'mac', 'epoch:win')! }
      const inStepMark = kv(mac, 'mac', 'mark:win')!.split(' ')[1]
      await stopped(win)
      const putBack = fileOf(win, 'win')
      win = await machine('win', 27991, 27992, 'mac', token, lease, {}, win.root)
      for (let i = 0; i < 5; i++) win.set('o/r#2', { title: `approved, ${i}` })
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'approved, 4')
      await stopped(mac)
      await stopped(win)
      putBack()
      win = await machine('win', 27991, 27992, 'mac', token, lease, {}, win.root)
      for (let i = 0; i < 40; i++) win.set('o/r#3', { title: `since, ${i}` })
      await until(async () => (await win.ask()).prs['o/r#3']?.title === 'since, 39')

      // a machine that sends no mark is answered by the numbers alone, as before; one that only took what is still
      // in win's log is answered too
      const since = Number(kv(mac, 'mac', 'applied:win')),
        epoch = kv(mac, 'mac', 'epoch:win')
      const unmarked = await askWin(27991, token, { since, epoch, speaks: 2 })
      assert.ok(unmarked.changes.length && unmarked.head > since)

      mac = await machine('mac', 27992, 27991, 'win', token, lease, {}, mac.root)
      await until(async () => /went another way.*Each keeps its own/.test((await mac.ask()).status.stateError ?? ''))
      await new Promise((r) => setTimeout(r, 1000)) // (asked again five times)
      const m = await mac.ask(),
        w = await win.ask()
      assert.deepEqual([m.prs['o/r#2']?.title, m.prs['o/r#3']], ['approved, 4', undefined])
      assert.deepEqual([w.prs['o/r#2'], w.prs['o/r#3']?.title], [undefined, 'since, 39'])
      assert.equal(w.held, false)
      assert.equal(w.said.length, 1)
      assert.match(w.said[0], /win lost its last changes.*still on mac/)
      assert.ok((await askWin(27991, token, { ...inStep, mark: inStepMark, speaks: 3 })).changes.length)

      // still so after win started again, and once its log no longer has that change
      await stopped(win)
      const d = new DatabaseSync(join(win.state, 'state.win.db'))
      d.prepare('DELETE FROM changes WHERE seq <= ?').run(since + 1)
      d.close()
      win = await machine('win', 27991, 27992, 'mac', token, lease, {}, win.root)
      await until(async () => (await win.ask()).said.length > 0)
      const mark = kv(mac, 'mac', 'mark:win')!.split(' ')[1]
      assert.match((await askWin(27991, token, { since, epoch, mark, speaks: 3 })).error, /Each keeps its own/)
      assert.equal((await mac.ask()).prs['o/r#2']?.title, 'approved, 4')

      // you go on with mac's: win takes it whole, and keeps what it had
      writeFileSync(lease, 'mac')
      await until(async () => (await win.ask()).prs['o/r#2']?.title === 'approved, 4')
      assert.equal((await win.ask()).prs['o/r#3'], undefined)
      assert.ok(kept(win).some((prs) => prs['o/r#3'] === 'since, 39'))
      // and back: win runs it again, and mac follows
      writeFileSync(lease, 'win')
      await until(async () => (await mac.ask()).status.following === 'win')
      win.set('o/r#4', { title: 'after' })
      await until(async () => (await mac.ask()).prs['o/r#4']?.title === 'after' && (await mac.ask()).status.caughtUp)
      assert.equal((await mac.ask()).prs['o/r#2']?.title, 'approved, 4')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'started again with nothing lost, on either side and in any order, a machine and its follower go on by changes alone',
  { timeout: 60_000 },
  async () => {
    const token = 'b'.repeat(64)
    let win = await machine('win', 28001, 28002, 'mac', token)
    let mac = await machine('mac', 28002, 28001, 'win', token)
    try {
      win.set('o/r#1', { title: 'one' })
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'one')
      const taken = () => mac.said.filter((l) => /took all/.test(l)).length
      for (let i = 0; i < 3; i++) {
        await stopped(mac)
        if (i) await stopped(win)
        if (i) win = await machine('win', 28001, 28002, 'mac', token, undefined, {}, win.root)
        for (let k = 0; k < 10; k++) win.set('o/r#2', { title: `round ${i}, ${k}` })
        // a follower from before the marks: what it took is known by its number alone
        if (i === 2) {
          const d = new DatabaseSync(join(mac.state, 'state.mac.db'))
          d.prepare("DELETE FROM kv WHERE k = 'mark:win'").run()
          d.close()
        }
        mac = await machine('mac', 28002, 28001, 'win', token, undefined, {}, mac.root)
        await until(async () => {
          const s = await mac.ask()
          return s.prs['o/r#2']?.title === `round ${i}, 9` && s.status.caughtUp
        })
        assert.equal(taken(), 0)
        assert.ok(kv(mac, 'mac', 'mark:win')) // (from the first answer on, it has one)
      }
      const w = await win.ask()
      assert.deepEqual([w.held, w.said, (await mac.ask()).said], [false, [], []])
      assert.equal(kv(win, 'win', 'refused'), undefined)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

/** win and mac, and a lease that moves between them. */
const pair = async (port: number) => {
  const token = 'c'.repeat(64),
    lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
  writeFileSync(lease, 'win')
  const start = {
    win: (root?: string) => machine('win', port, port + 1, 'mac', token, lease, {}, root),
    mac: (root?: string) => machine('mac', port + 1, port, 'win', token, lease, {}, root),
    // a third one: it knows of both, and is told apart from them by its own port
    pi: async (root?: string) => {
      const pi = root ?? mkdtempSync(join(tmpdir(), 'rd-replica-pi-'))
      const hosts = join(pi, 'state', 'concierge', 'hosts')
      mkdirSync(hosts, { recursive: true })
      writeFileSync(join(hosts, 'mac.json'), JSON.stringify({ worker: `http://127.0.0.1:${port + 1}` }))
      return machine('pi', port + 2, port, 'win', token, lease, {}, pi)
    },
  }
  return {
    token,
    lease: (to: string) => writeFileSync(lease, to),
    start,
    win: await start.win(),
    mac: await start.mac(),
  }
}
const inStep = async (m: Machine, title: string, key = 'o/r#1') => {
  const s = await m.ask()
  return s.prs[key]?.title === title && s.status.caughtUp
}
const quietly = async (...ms: Machine[]) => {
  for (const m of ms) assert.deepEqual((await m.ask()).said, [])
}
/** `m` holds `title`, and loses it with the power: stopped, its file is what it was before. */
const loses = async (
  m: Machine,
  name: string,
  start: (root?: string) => Promise<Machine>,
  write: (m: Machine) => Promise<void>,
) => {
  await stopped(m)
  const putBack = fileOf(m, name)
  const again = await start(m.root)
  await write(again)
  await stopped(again)
  putBack()
}

test(
  'a machine that lost its last changes, followed the one that had them and runs Concierge again is followed as before, each time',
  { timeout: 120_000 },
  async () => {
    const f = await pair(28011)
    let { win } = f
    const { mac } = f
    try {
      win.set('o/r#1', { title: 'first' })
      await until(() => inStep(mac, 'first'))
      for (const round of [1, 2]) {
        await loses(win, 'win', f.start.win, async (w) => {
          for (let i = 0; i < 5; i++) w.set('o/r#1', { title: `round ${round}, ${i}` })
          await until(() => inStep(mac, `round ${round}, 4`))
        })
        f.lease('mac')
        await until(async () => (await mac.ask()).status.following === undefined)
        for (let i = 0; i < 20; i++) mac.set('o/r#2', { title: `on mac, ${round}.${i}` })
        win = await f.start.win(win.root)
        await until(() => inStep(win, `on mac, ${round}.19`, 'o/r#2'))
        assert.equal((await win.ask()).prs['o/r#1'].title, `round ${round}, 4`)
        f.lease('win')
        await until(async () => (await win.ask()).status.following === undefined)
        win.set('o/r#3', { title: `back on win, ${round}` })
        await until(() => inStep(mac, `back on win, ${round}`, 'o/r#3'))
        await quietly(win, mac)
        assert.equal(kv(win, 'win', 'refused'), undefined)
      }
      // and a loss after the return is still one: mac is off while win writes past what it lost
      await loses(win, 'win', f.start.win, async (w) => {
        for (let i = 0; i < 3; i++) w.set('o/r#4', { title: `lost, ${i}` })
        await until(() => inStep(mac, 'lost, 2', 'o/r#4'))
        await stopped(mac)
      })
      win = await f.start.win(win.root)
      for (let i = 0; i < 20; i++) win.set('o/r#5', { title: `past it, ${i}` })
      await until(async () => (await win.ask()).prs['o/r#5']?.title === 'past it, 19')
      f.mac = await f.start.mac(mac.root)
      await until(async () => /Each keeps its own/.test((await f.mac.ask()).status.stateError ?? ''))
      assert.equal((await f.mac.ask()).prs['o/r#4'].title, 'lost, 2')
      assert.match((await win.ask()).said.join(' '), /still on mac/)
    } finally {
      win.p.kill()
      mac.p.kill()
      f.mac.p.kill()
    }
  },
)

test(
  'a third machine through a loss, a failover and a return: one that was off all the while is followed on, one that followed too, and one that alone has a lost change is not overwritten',
  { timeout: 120_000 },
  async () => {
    const f = await pair(28021)
    let { win, mac } = f
    let pi = await f.start.pi()
    try {
      win.set('o/r#1', { title: 'first' })
      await until(async () => (await inStep(mac, 'first')) && (await inStep(pi, 'first')))
      for (const how of ['off all the while', 'on, and ahead of mac'] as const) {
        await loses(win, 'win', f.start.win, async (w) => {
          w.set('o/r#1', { title: how })
          await until(async () => (await inStep(mac, how)) && (await inStep(pi, how)))
          if (how === 'off all the while') return stopped(pi) as Promise<void>
          // pi takes changes mac never gets
          await stopped(mac)
          for (let i = 0; i < 4; i++) w.set('o/r#6', { title: `pi alone, ${i}` })
          await until(() => inStep(pi, 'pi alone, 3', 'o/r#6'))
        })
        f.lease('mac')
        if (how !== 'off all the while') mac = await f.start.mac(mac.root)
        await until(async () => (await mac.ask()).status.following === undefined)
        for (let i = 0; i < 20; i++) mac.set('o/r#2', { title: `${how}, ${i}` })
        win = await f.start.win(win.root)
        await until(() => inStep(win, `${how}, 19`, 'o/r#2'))
        // (it follows mac: what mac never had is said and kept aside, and its state is mac's from then on)
        if (how !== 'off all the while') await until(() => inStep(pi, `${how}, 19`, 'o/r#2'))
        f.lease('win')
        await until(async () => (await win.ask()).status.following === undefined)
        if (how === 'off all the while') pi = await f.start.pi(pi.root)
        win.set('o/r#3', { title: how })
        await until(async () => (await inStep(mac, how, 'o/r#3')) && (await inStep(pi, how, 'o/r#3')))
        assert.equal((await pi.ask()).prs['o/r#2'].title, `${how}, 19`)
        assert.deepEqual((await win.ask()).said, (await mac.ask()).said)
        assert.ok(!(await win.ask()).said.some((a: string) => /still on/.test(a)))
      }

      // pi alone has the lost changes and is off through the failover: nobody replaces them
      await loses(win, 'win', f.start.win, async (w) => {
        w.set('o/r#1', { title: 'last' })
        await until(async () => (await inStep(mac, 'last')) && (await inStep(pi, 'last')))
        await stopped(mac)
        for (let i = 0; i < 4; i++) w.set('o/r#7', { title: `only pi, ${i}` })
        await until(() => inStep(pi, 'only pi, 3', 'o/r#7'))
        await stopped(pi)
      })
      f.lease('mac')
      mac = await f.start.mac(mac.root)
      for (let i = 0; i < 20; i++) mac.set('o/r#2', { title: `without pi, ${i}` })
      win = await f.start.win(win.root)
      await until(() => inStep(win, 'without pi, 19', 'o/r#2'))
      f.lease('win')
      await until(async () => (await win.ask()).status.following === undefined)
      win.set('o/r#3', { title: 'without pi' })
      await until(() => inStep(mac, 'without pi', 'o/r#3'))
      pi = await f.start.pi(pi.root)
      await until(async () => /Each keeps its own/.test((await pi.ask()).status.stateError ?? ''))
      assert.equal((await pi.ask()).prs['o/r#7'].title, 'only pi, 3')
      assert.match((await win.ask()).said.join(' '), /still on pi/)
    } finally {
      for (const m of [win, mac, pi]) m.p.kill()
    }
  },
)

test(
  'a state whose pages are of two moments is taken as it was at one: evened out first, or not at all if the other machine is gone by then',
  { timeout: 60_000 },
  async () => {
    const mac = await machine('mac', 28032, 28031, 'win', 'd'.repeat(64))
    const pr = (title: string) => JSON.stringify({ title })
    // win, whose state moves while its pages are read: #1 is read before the change 8, #2 and #3 after 9
    let log: 'gone' | 'there' | 'again' = 'gone',
      asked = 0
    const win = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const { after, since } = JSON.parse(body)
        const answer = (o: object, code = 200) => {
          res.writeHead(code, { 'content-type': 'application/json' })
          res.end(JSON.stringify(o))
        }
        const at = (head: number) => ({ speaks: 2, epoch: 'e', head, proc: 'p' })
        if (req.url === '/x/replica' && !since) return answer({ ...at(7), upto: 7, count: 3 })
        if (req.url === '/x/replica') {
          asked++
          if (log === 'gone') return answer({ error: 'gone' }, 500)
          // (started again meanwhile: what it says now is not of the state the pages were read from)
          const from = log === 'again' ? { ...at(10), proc: 'q' } : at(10)
          if (since === 7)
            return answer({
              ...from,
              upto: 9,
              more: true,
              changes: [
                { key: 'prs/o/r#1', value: pr('after') },
                { key: 'prs/o/r#2', value: pr('after') },
              ],
            })
          return answer({ ...from, upto: 10, changes: since < 10 ? [{ key: 'prs/o/r#3', value: null }] : [] })
        }
        if (req.url !== '/x/replica-page') return answer({ error: 'no' }, 500)
        if (!after) return answer({ ...at(7), part: [['prs/o/r#1', pr('before')]] })
        const part = after === 'prs/o/r#1' ? ['prs/o/r#2', 'prs/o/r#3'].map((k) => [k, pr('after')]) : []
        answer({ ...at(9), part })
      })
    })
    try {
      win.listen(28031, '127.0.0.1')
      for (const how of ['gone', 'again'] as const) {
        log = how
        asked = 0
        await until(async () => {
          assert.deepEqual((await mac.ask()).prs, {}, how)
          return asked > 2
        })
      }
      log = 'there'
      await until(async () => {
        const s = await mac.ask()
        if (!Object.keys(s.prs).length) return false
        assert.deepEqual(s.prs, { 'o/r#1': { title: 'after' }, 'o/r#2': { title: 'after' } })
        return s.status.applied === 10
      })
    } finally {
      win.close()
      mac.p.kill()
    }
  },
)

test(
  'work a follower did while it ran Concierge, that the machine it follows never took, is not replaced without a word; a new machine that only takes a state has nothing to say',
  { timeout: 90_000 },
  async () => {
    const f = await pair(28041)
    let { win } = f
    const { mac } = f
    try {
      win.set('o/r#1', { title: 'first' })
      await until(() => inStep(mac, 'first'))
      await quietly(win, mac) // mac was new: what it began with is nobody's work
      await loses(win, 'win', f.start.win, async (w) => {
        for (let i = 0; i < 5; i++) w.set('o/r#1', { title: `win, ${i}` })
        await until(() => inStep(mac, 'win, 4'))
      })
      f.lease('mac')
      await until(async () => (await mac.ask()).status.following === undefined)
      for (let i = 0; i < 20; i++) mac.set('o/r#2', { title: `mac, ${i}` })
      win = await f.start.win(win.root)
      await until(() => inStep(win, 'mac, 19', 'o/r#2'))
      await quietly(win, mac)
      await stopped(win)
      mac.set('o/r#9', { title: 'late' })
      await until(async () => (await mac.ask()).prs['o/r#9']?.title === 'late')
      f.lease('win')
      win = await f.start.win(win.root)
      win.set('o/r#3', { title: 'back on win' })
      await until(() => inStep(mac, 'back on win', 'o/r#3'))
      await until(async () => !(await mac.ask()).prs['o/r#9'])
      assert.ok(kept(mac).some((c) => c['o/r#9'] === 'late'))
      assert.match((await mac.ask()).said.join(' '), /mac held work win had never taken/)
      await until(async () => /mac held work win had never taken/.test((await win.ask()).said.join(' '))) // (where you look)
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a third machine on the version before, or just updated from it, is not refused for changes it has no more: it is judged by the numbers and the digest, until it can say what it has',
  { timeout: 90_000 },
  async () => {
    const f = await pair(28051)
    let { win, mac } = f
    let pi = await f.start.pi()
    try {
      win.set('o/r#1', { title: 'first' })
      await until(async () => (await inStep(mac, 'first')) && (await inStep(pi, 'first')))
      await loses(win, 'win', f.start.win, async (w) => {
        w.set('o/r#1', { title: 'second' })
        await until(async () => (await inStep(mac, 'second')) && (await inStep(pi, 'second')))
        await stopped(mac)
        w.set('o/r#6', { title: 'pi alone' })
        await until(() => inStep(pi, 'pi alone', 'o/r#6'))
      })
      const took = { since: Number(kv(pi, 'pi', 'applied:win')), epoch: kv(pi, 'pi', 'epoch:win')! }
      f.lease('mac')
      mac = await f.start.mac(mac.root)
      mac.set('o/r#2', { title: 'on mac' })
      win = await f.start.win(win.root)
      await until(async () => (await inStep(win, 'on mac', 'o/r#2')) && (await inStep(pi, 'on mac', 'o/r#2')))
      // pi as the version before leaves it: it followed mac, and still says what it once took of win
      await stopped(pi)
      const d = new DatabaseSync(join(pi.state, 'state.pi.db'))
      d.exec("DELETE FROM kv WHERE k = 'exact' OR k LIKE 'mark:%'")
      const put = d.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
      put.run('applied:win', String(took.since))
      put.run('epoch:win', took.epoch)
      d.close()
      f.lease('win')
      await until(async () => (await win.ask()).status.following === undefined)
      // it may be further on than win's log, for as long as win does nothing: not a loss either
      const early = await askWin(28051, f.token, { since: 99, epoch: took.epoch, by: 'pi' })
      assert.match(early.error, /asked again as it goes on/)
      for (let i = 0; i < 5; i++) win.set('o/r#3', { title: `back on win, ${i}` })
      await until(() => inStep(mac, 'back on win, 4', 'o/r#3'))
      // on the version before: it is told the identity it knows, and goes on by changes
      const old = await askWin(28051, f.token, { ...took, by: 'pi' })
      assert.equal(old.error, undefined)
      assert.equal(old.epoch, took.epoch)
      // one that says what it took is exact is held to it
      const sure = await askWin(28051, f.token, { ...took, by: 'po', speaks: 3 })
      assert.match(sure.error, /Each keeps its own/)
      const said = (await win.ask()).said.length
      // updated: in step, and exact from then on
      pi = await f.start.pi(pi.root)
      await until(() => inStep(pi, 'back on win, 4', 'o/r#3'))
      await until(async () => kv(pi, 'pi', 'epoch:win') === kv(win, 'win', 'epoch') && !!kv(pi, 'pi', 'exact'))
      win.set('o/r#3', { title: 'and on' })
      await until(() => inStep(pi, 'and on', 'o/r#3'))
      assert.equal((await win.ask()).said.length, said)
      assert.equal((await pi.ask()).status.stateError, undefined)
    } finally {
      for (const m of [win, mac, pi]) m.p.kill()
    }
  },
)

test(
  'a machine with an older state takes over: whoever holds work of a third one that it never took says so, that third one too',
  { timeout: 90_000 },
  async () => {
    const f = await pair(28061)
    let { win, mac } = f
    const pi = await f.start.pi()
    try {
      win.set('o/r#1', { title: 'first' })
      await until(async () => (await inStep(mac, 'first')) && (await inStep(pi, 'first')))
      await loses(win, 'win', f.start.win, async (w) => {
        await until(async () => (await inStep(mac, 'first')) && (await inStep(pi, 'first')))
        await stopped(mac)
        for (let i = 0; i < 5; i++) w.set('o/r#6', { title: `pi alone, ${i}` })
        await until(() => inStep(pi, 'pi alone, 4', 'o/r#6'))
      })
      f.lease('mac')
      mac = await f.start.mac(mac.root)
      for (let i = 0; i < 10; i++) mac.set('o/r#2', { title: `mac worked, ${i}` })
      await until(() => inStep(pi, 'mac worked, 9', 'o/r#2'))
      await stopped(mac)
      f.lease('win')
      win = await f.start.win(win.root)
      win.set('o/r#3', { title: 'win again' })
      await until(() => inStep(pi, 'win again', 'o/r#3'))
      await until(async () => (await pi.ask()).said.some((a: string) => /^pi .*had never taken/.test(a))) // (its state is taken whole at the second look)
      assert.ok(kept(pi).some((c) => c['o/r#2'] === 'mac worked, 9'))
      assert.match((await pi.ask()).said.join(' '), /held work win had never taken \(mac's\)/)
      mac = await f.start.mac(mac.root)
      await until(() => inStep(mac, 'win again', 'o/r#3'))
      await until(async () => (await mac.ask()).said.some((a: string) => /^mac .*had never taken/.test(a))) // (its state is taken whole at the second look)
      assert.ok(kept(mac).some((c) => c['o/r#2'] === 'mac worked, 9'))
      assert.match((await mac.ask()).said.join(' '), /held work win had never taken \(its own/)
      // and win, where you look, says both
      await until(async () => {
        const said = (await win.ask()).said.join(' ')
        return /pi held work win had never taken \(mac's\)/.test(said) && /mac held .*\(its own\)/.test(said)
      })
    } finally {
      for (const m of [win, mac, pi]) m.p.kill()
    }
  },
)

test(
  'a machine that takes the newest state back from another holds what that one had of every machine: whose work is in it is not told it was replaced',
  { timeout: 90_000 },
  async () => {
    const f = await pair(28071)
    let { win, mac } = f
    const pi = await f.start.pi()
    // (win asks pi too)
    writeFileSync(join(win.state, 'hosts', 'pi.json'), JSON.stringify({ worker: 'http://127.0.0.1:28073' }))
    try {
      win.set('o/r#1', { title: 'first' })
      await until(async () => (await inStep(mac, 'first')) && (await inStep(pi, 'first')))
      await loses(win, 'win', f.start.win, async (w) => {
        w.set('o/r#1', { title: 'second' })
        await until(async () => (await inStep(mac, 'second')) && (await inStep(pi, 'second')))
      })
      f.lease('mac')
      await until(async () => (await mac.ask()).status.following === undefined)
      for (let i = 0; i < 10; i++) mac.set('o/r#2', { title: `mac worked, ${i}` })
      await until(() => inStep(pi, 'mac worked, 9', 'o/r#2'))
      await stopped(mac)
      f.lease('win')
      win = await f.start.win(win.root)
      await until(async () => (await win.ask()).prs['o/r#2']?.title === 'mac worked, 9')
      win.set('o/r#3', { title: 'win again' })
      mac = await f.start.mac(mac.root)
      await until(() => inStep(mac, 'win again', 'o/r#3'))
      assert.equal((await mac.ask()).prs['o/r#2'].title, 'mac worked, 9')
      assert.doesNotMatch((await mac.ask()).said.join(' '), /had never taken/)
    } finally {
      for (const m of [win, mac, pi]) m.p.kill()
    }
  },
)

test(
  'a follower whose state is not what it should be puts it right by itself: nothing of its own is lost, so no one is told',
  { timeout: 60_000 },
  async () => {
    const f = await pair(28151)
    const { win } = f
    let { mac } = f
    try {
      win.set('o/r#1', { title: 'as win has it' })
      await until(() => inStep(mac, 'as win has it'))
      await stopped(mac)
      // one entry went wrong on mac (a character cut in two on its way did this), with nothing done there
      const d = new DatabaseSync(join(mac.state, 'state.mac.db'))
      d.prepare("UPDATE entries SET value = replace(value, 'as win has it', 'cut') WHERE key = 'prs/o/r#1'").run()
      d.close()
      mac = await f.start.mac(mac.root)
      // (what it held is still kept, for who looks into it)
      await until(async () => kept(mac).some((c) => c['o/r#1'] === 'cut'))
      await until(() => inStep(mac, 'as win has it'))
      assert.deepEqual([(await mac.ask()).said, (await win.ask()).said], [[], []])
      assert.equal(kv(mac, 'mac', 'notices') ?? '[]', '[]')
    } finally {
      for (const m of [win, mac]) m.p.kill()
    }
  },
)

test(
  'what was replaced on a follower is said on the machine that runs Concierge too, kept through a restart until it is, and the copy it names stays',
  { timeout: 120_000 },
  async () => {
    const f = await pair(28081)
    let { win, mac } = f
    const named = (said: string[]) =>
      said.flatMap((a) => /snapshots folder: (before-replace\.\S+\.db)\./.exec(a)?.[1] ?? [])
    const differ = async (n: number) => {
      // mac works alone, and win never takes it
      await stopped(win)
      f.lease('mac')
      await until(async () => (await mac.ask()).status.following === undefined)
      mac.set('o/r#9', { title: `late, ${n}` })
      await until(async () => (await mac.ask()).prs['o/r#9']?.title === `late, ${n}`)
      await stopped(mac)
      f.lease('win')
      win = await f.start.win(win.root)
      win.set('o/r#3', { title: `win, ${n}` })
      await until(async () => (await win.ask()).prs['o/r#3']?.title === `win, ${n}`)
    }
    try {
      win.set('o/r#1', { title: 'first' })
      await until(() => inStep(mac, 'first'))
      await differ(0)
      // nobody to tell: kept, and shown again after each restart
      await stopped(win)
      const d = new DatabaseSync(join(mac.state, 'state.mac.db'))
      const put = d.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
      const kept0 = { machine: 'mac', from: 'win', text: 'mac was replaced. Kept: before.' }
      put.run('notices', JSON.stringify([kept0]))
      d.close()
      for (let i = 0; i < 2; i++) {
        mac = await f.start.mac(mac.root)
        await until(async () => (await mac.ask()).said.includes(kept0.text))
        await stopped(mac)
        assert.match(kv(mac, 'mac', 'notices')!, /mac was replaced/)
      }
      // one that knows: it is in its state, once, and then in every machine's
      win = await f.start.win(win.root)
      mac = await f.start.mac(mac.root)
      const has = async (m: Machine) => (await m.ask()).said.filter((a: string) => a === kept0.text).length
      await until(async () => (await has(win)) === 1 && kv(mac, 'mac', 'notices') === '[]')
      await stopped(win)
      win = await f.start.win(win.root)
      assert.equal(await has(win), 1)
      await until(async () => (await has(mac)) === 1)
      // the copies it names stay, though more than three are made. (what `differ` left the first time is one: replaced when
      // both were on again)
      const saysOf = (n: number) => until(async () => named((await win.ask()).said).length === n)
      await saysOf(1)
      for (let n = 1; n <= 5; n++) {
        await differ(n)
        mac = await f.start.mac(mac.root)
        await until(() => inStep(mac, `win, ${n}`, 'o/r#3'))
        await saysOf(n + 1)
      }
      const files = readdirSync(join(mac.state, 'snapshots'))
      for (const c of named((await win.ask()).said)) assert.ok(files.includes(c), c)
      for (let n = 0; n <= 5; n++)
        assert.ok(
          kept(mac).some((c) => c['o/r#9'] === `late, ${n}`),
          `late, ${n}`,
        )
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine that ran Concierge for the first time and lost all of that with the power is not taken for a new one: what it did comes back from its follower',
  { timeout: 60_000 },
  async () => {
    const f = await pair(28091)
    const { win } = f
    let { mac } = f
    try {
      win.set('o/r#1', { title: 'first' })
      await until(() => inStep(mac, 'first'))
      await loses(mac, 'mac', f.start.mac, async (m) => {
        f.lease('mac')
        await until(async () => (await m.ask()).status.following === undefined)
        for (let i = 0; i < 5; i++) m.set('o/r#2', { title: `mac, ${i}` })
        await until(() => inStep(win, 'mac, 4', 'o/r#2'))
      })
      mac = await f.start.mac(mac.root)
      await until(async () => (await mac.ask()).prs['o/r#2']?.title === 'mac, 4')
      mac.set('o/r#3', { title: 'and on' })
      await until(() => inStep(win, 'and on', 'o/r#3'))
      assert.equal((await win.ask()).prs['o/r#2'].title, 'mac, 4')
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

test(
  'a machine that follows one on the version before compares states with it too, and takes its whole state once when they differ',
  { timeout: 60_000 },
  async () => {
    const fix = { id: 'f1', pr: 'o/r#1', commits: ['c1'], subjects: ['s'], state: 'pending', patch: 'a text' }
    const entries: [string, string][] = [
      ['fixes/f1', JSON.stringify(fix)],
      ['prs/o/r#1', JSON.stringify({ title: 'one' })],
    ]
    const theirs = new StateDb(':memory:')
    theirs.replace(new Map(entries))
    const asked = { whole: 0, changes: 0 }
    // win: its first answer leaves something out, as when both had saved what the other never took
    const win = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        if (req.url !== '/x/replica') return res.writeHead(500).end('{}')
        const { since } = JSON.parse(body)
        const n = since ? ++asked.changes && 0 : ++asked.whole
        res.writeHead(200, { 'content-type': 'application/json' })
        const what = since ? { changes: [] } : { full: n === 1 ? entries.slice(0, 1) : entries }
        // (the first time whole is not compared again: it is what it is told to be)
        const digest = n === 1 ? undefined : theirs.digest()
        res.end(JSON.stringify({ epoch: 'e', head: 7, upto: 7, digest, ...what }))
      })
    })
    await new Promise<void>((ok) => win.listen(28101, '127.0.0.1', ok))
    const mac = await machine('mac', 28102, 28101, 'win', 'e'.repeat(64))
    try {
      await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'one')
      const at = asked.changes
      await until(async () => asked.changes > at + 3)
      assert.equal(asked.whole, 2) // (once, and in step from then on)
      assert.equal((await mac.ask()).patches.f1, 'a text')
    } finally {
      win.close()
      mac.p.kill()
    }
  },
)

for (const also of [false, true])
  test(
    `a later value of an entry the other machine has an older one of is not written over by that machine's log before it is kept and said${also ? ', with another entry only this one has' : ''}`,
    { timeout: 60_000 },
    async () => {
      const f = await pair(also ? 28121 : 28111)
      let { win, mac } = f
      try {
        win.set('o/r#0', { title: 'first' })
        await until(() => inStep(mac, 'first', 'o/r#0'))
        f.lease('mac')
        await until(async () => (await mac.ask()).status.following === undefined)
        mac.set('o/r#1', { title: 'seen by win' })
        await until(() => inStep(win, 'seen by win'))
        // win is off, and mac goes on with the same entry; then it is off too, and win takes over with what it had
        await stopped(win)
        mac.set('o/r#1', { title: 'late' })
        if (also) mac.set('o/r#2', { title: 'late too' })
        await until(async () => (await mac.ask()).prs['o/r#1']?.title === 'late')
        await stopped(mac)
        f.lease('win')
        win = await f.start.win(win.root)
        mac = await f.start.mac(mac.root)
        await until(() => inStep(mac, 'seen by win'))
        for (const m of [mac, win])
          await until(async () => /mac held work win had never taken \(its own\)/.test((await m.ask()).said.join(' ')))
        const said = (await win.ask()).said as string[]
        assert.equal(said.length, 1)
        // the copy it names has what was replaced
        const copy = /snapshots folder: (before-replace\.\S+\.db)\./.exec(said[0])![1]
        const d = new DatabaseSync(join(mac.state, 'snapshots', copy), { readOnly: true })
        const title = (key: string) =>
          JSON.parse(
            (d.prepare('SELECT value FROM entries WHERE key = ?').get(`prs/${key}`) as { value: string }).value,
          ).title
        assert.equal(title('o/r#1'), 'late')
        if (also) assert.equal(title('o/r#2'), 'late too')
        d.close()
      } finally {
        win.p.kill()
        mac.p.kill()
      }
    },
  )

test(
  'a follower that has only just started says whom it follows, and that it has not caught up, until its first look there has ended',
  { timeout: 60_000 },
  async () => {
    const token = 'f'.repeat(64)
    const win = await machine('win', 28131, 28132, 'mac', token)
    // (it looks once in three seconds: what it says before the first look can be read)
    const slow = { DECK_REPLICA_MS: '3000' }
    const mac = await machine('mac', 28132, 28131, 'win', token, undefined, slow)
    try {
      win.set('o/r#1', { title: 'behind this' })
      const { status, prs } = await mac.ask()
      assert.deepEqual(prs, {})
      assert.equal(status.caughtUp, false)
      assert.equal(status.following, 'win')
      await until(() => inStep(mac, 'behind this'))
      // the one that runs Concierge follows nobody, and has nothing to catch up with
      const { status: holds } = await win.ask()
      assert.deepEqual([holds.following, holds.caughtUp], [undefined, true])
    } finally {
      win.p.kill()
      mac.p.kill()
    }
  },
)

for (const [i, then] of (['an older value of it', 'nothing new'] as const).entries())
  test(
    `the lease comes while the last of a whole state is on its way: what this machine saves then is its own work, kept aside and said when the other one runs Concierge again and has ${then}`,
    { timeout: 60_000 },
    async () => {
      const lease = join(mkdtempSync(join(tmpdir(), 'rd-lease-')), 'holder')
      writeFileSync(lease, 'win')
      const entries: [string, string][] = [['prs/o/r#1', JSON.stringify({ title: 'on win' })]]
      const theirs = new StateDb(':memory:')
      theirs.replace(new Map(entries))
      // win: all of its state, and jobs that come in a second answer, which waits until it is let go
      let asked = () => {},
        letGo = () => {}
      const second = new Promise<void>((ok) => (asked = ok)),
        free = new Promise<void>((ok) => (letGo = ok))
      let later = 0,
        head = 7
      const win = createServer((req, res) => {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', async () => {
          const { since, after } = JSON.parse(body)
          const at = () => ({ speaks: 3, epoch: 'e', head, proc: 'p' })
          const answer = (o: object, code = 200) => {
            res.writeHead(code, { 'content-type': 'application/json' })
            res.end(JSON.stringify(o))
          }
          if (req.url === '/x/replica-page') return answer({ ...at(), part: after ? [] : entries })
          if (req.url !== '/x/replica') return answer({ error: 'no' }, 500)
          const says = { upto: head, digest: theirs.digest(), taken: {} }
          if (!since) return answer({ ...at(), ...says, count: 1, ...(!later && { jobsMore: true }) })
          if (!later++) {
            asked()
            await free
          }
          const changes = since < head ? entries.map(([key, value]) => ({ key, value })) : []
          answer({ ...at(), ...says, changes })
        })
      })
      await new Promise<void>((ok) => win.listen(28141 + 2 * i, '127.0.0.1', ok))
      const mac = await machine('mac', 28142 + 2 * i, 28141 + 2 * i, 'win', 'a'.repeat(64), lease)
      try {
        await second
        assert.equal((await mac.ask()).prs['o/r#1'].title, 'on win')
        writeFileSync(lease, 'mac')
        mac.set('o/r#1', { title: 'late' })
        await until(async () => (await mac.ask()).prs['o/r#1'].title === 'late')
        letGo()
        await until(async () => (await mac.ask()).status.following === undefined)
        if (then !== 'nothing new') head = 8
        writeFileSync(lease, 'win')
        await until(async () => (await mac.ask()).prs['o/r#1'].title === 'on win')
        await until(async () => /held work win had never taken \(its own\)/.test((await mac.ask()).said.join(' ')))
        assert.ok(kept(mac).some((c) => c['o/r#1'] === 'late'))
      } finally {
        letGo()
        win.close()
        mac.p.kill()
      }
    },
  )
