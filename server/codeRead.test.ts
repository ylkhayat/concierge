// The code an agent reads (codeRead.ts), with real repositories: a clone comes forward to what GitHub has and loses
// nothing on the way, an open pull request is laid beside it, and code that is on another machine is read there.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { AgentProcess } from './providers.ts'

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'rd-code-')))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.DECK_CLONES = join(tmp, 'clones')
process.env.CONCIERGE_FLEET = new URL('./testdata/fleet-test.mjs', import.meta.url).pathname
process.env.DECK_NAME = 'main'
process.env.HOLDER = 'main'
const { branchMoved, bringForward, codeNote, codeOf, inCode, pullsIn, readyHere, spawnOn } =
  await import('./codeRead.ts')
const { movedTrunk } = await import('./hooks.ts')
const { codeAt, machines, token } = await import('./machines.ts')
const { serveWorker } = await import('./worker.ts')
const { config, state } = await import('./store.ts')
after(() => rmSync(tmp, { recursive: true, force: true }))

const git = (dir: string, ...a: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
/** A repository "on GitHub" (bare), the place its commits are made in, and Concierge's clone of it. */
function repo(name: string) {
  const hub = join(tmp, `${name}.git`),
    work = join(tmp, `${name}-work`),
    clone = join(tmp, 'clones', `acme__${name}`)
  mkdirSync(join(tmp, 'clones'), { recursive: true })
  execFileSync('git', ['init', '-q', '--bare', '-b', 'develop', hub])
  execFileSync('git', ['init', '-q', '-b', 'develop', work])
  git(work, 'remote', 'add', 'origin', hub)
  const commit = (file: string, text: string, ...to: string[]) => {
    writeFileSync(join(work, file), text)
    git(work, 'add', '-A')
    git(work, 'commit', '-qm', text)
    git(work, 'push', '-q', '-f', 'origin', ...(to.length ? to : ['HEAD:develop']))
    return git(work, 'rev-parse', 'HEAD')
  }
  const first = commit('seat.ts', 'one')
  execFileSync('git', ['clone', '-q', hub, clone], { stdio: 'ignore' })
  return { work, clone, commit, first }
}
const reads = (dir: string, f = 'seat.ts') => readFileSync(join(dir, f), 'utf8')

test('a clone comes forward to what GitHub has, its history rewritten or not', async () => {
  const { work, clone, commit } = repo('fwd')
  commit('seat.ts', 'two')
  await bringForward(clone)
  assert.equal(reads(clone), 'two')
  const was = git(clone, 'rev-parse', 'HEAD')
  git(work, 'reset', '-q', '--hard', 'HEAD~1')
  const now = commit('seat.ts', 'two, rewritten')
  await bringForward(clone)
  assert.equal(git(clone, 'rev-parse', 'HEAD'), now)
  assert.deepEqual(kept(clone), []) // (GitHub gave it that one: nothing of anybody's)
  assert.notEqual(was, now)
})

const kept = (dir: string) =>
  git(dir, 'for-each-ref', '--format=%(refname)', 'refs/concierge/kept').split('\n').filter(Boolean)
/** A process at work in a folder, as an agent's. */
async function working(dir: string) {
  const p = spawn('sleep', ['60'], { cwd: dir, stdio: 'ignore' })
  await new Promise((ok) => p.once('spawn', ok))
  return () => new Promise((ok) => (p.once('close', ok), p.kill()))
}

test('whatever is left in it is kept aside, an agent there or not: it is always on the default branch', async () => {
  const leave: Record<string, (dir: string) => void> = {
    'a change': (d) => writeFileSync(join(d, 'seat.ts'), 'mine'),
    'a commit': (d) => {
      writeFileSync(join(d, 'seat.ts'), 'mine')
      git(d, 'commit', '-qam', 'mine')
    },
    'another branch': (d) => {
      git(d, 'checkout', '-q', '-b', 'feature')
      writeFileSync(join(d, 'seat.ts'), 'mine')
      git(d, 'commit', '-qam', 'mine')
    },
    'no branch': (d) => git(d, 'checkout', '-q', '--detach'),
    'a file in the way': (d) => writeFileSync(join(d, 'other.ts'), 'mine'),
    'a rebase half done': (d) => {
      git(d, 'checkout', '-q', '-b', 'feature')
      writeFileSync(join(d, 'seat.ts'), 'mine')
      git(d, 'commit', '-qam', 'mine')
      git(d, 'checkout', '-q', '-b', 'onto', 'HEAD~1')
      writeFileSync(join(d, 'seat.ts'), 'theirs')
      git(d, 'commit', '-qam', 'theirs')
      assert.throws(() => git(d, 'rebase', 'onto', 'feature'))
    },
  }
  for (const [what, by] of Object.entries(leave)) {
    const { clone, commit } = repo(`left-${what.replace(/ /g, '-')}`)
    by(clone)
    const now = commit('other.ts', 'two')
    const done = await working(clone)
    assert.equal(await bringForward(clone), undefined, what)
    await done()
    assert.equal(git(clone, 'rev-parse', 'HEAD'), now, what)
    assert.equal(git(clone, 'symbolic-ref', '--short', 'HEAD'), 'develop', what)
    assert.equal(reads(clone, 'other.ts'), 'two', what)
    assert.equal(reads(clone), 'one', what)
    // (GitHub has what was on no branch; a rebase is where it began, where it stopped, and the change it stopped on)
    assert.equal(kept(clone).length, { 'no branch': 0, 'a rebase half done': 3 }[what] ?? 1, what)
    if (['a change', 'a commit', 'another branch'].includes(what))
      assert.equal(git(clone, 'show', `${kept(clone)[0]}:seat.ts`), 'mine', what)
    if (what === 'a file in the way') assert.equal(git(clone, 'show', `${kept(clone)[0]}:other.ts`), 'mine')
    if (what === 'a rebase half done') assert.equal(git(clone, 'show', 'feature:seat.ts'), 'mine') // its branch is whole
  }
})

/** Run `go` with something done just before its first git command that has `when` in it: an agent's, at the worst moment. */
async function justBefore<T>(when: string, does: string, go: () => Promise<T>) {
  const bin = mkdtempSync(join(tmp, 'bin-')),
    then = join(bin, 'then'),
    path = process.env.PATH,
    real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  writeFileSync(then, does)
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh\ncase "$*" in *"${when}"*) if [ -f '${then}' ]; then mv '${then}' '${then}.now'; PATH='${path}' sh '${then}.now' >/dev/null 2>&1; fi;; esac\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  )
  process.env.PATH = `${bin}:${path}`
  return go().finally(() => {
    process.env.PATH = path
    assert.ok(!existsSync(then), `no git command had ${when}`)
  })
}

test('no commit is lost, on its own default branch or in a rebase of it; a lock a dead git left does not stop it', async () => {
  const mine = (d: string, text: string) => {
    writeFileSync(join(d, 'seat.ts'), text)
    git(d, 'commit', '-qam', text)
    return git(d, 'rev-parse', 'HEAD')
  }
  const isKept = (d: string, sha: string) =>
    assert.ok(
      kept(d).some((k) => git(d, 'rev-list', k).includes(sha)),
      sha,
    )
  const a = repo('switched').clone
  git(a, 'branch', 'feature')
  const c = mine(a, 'mine')
  git(a, 'checkout', '-q', 'feature')
  assert.equal(await bringForward(a), undefined)
  isKept(a, c)
  const { clone: b, commit } = repo('trunk-rebase')
  const c1 = mine(b, 'c1'),
    c2 = mine(b, 'c2')
  commit('seat.ts', 'theirs')
  git(b, 'fetch', '-q', 'origin')
  assert.throws(() => git(b, 'rebase', 'origin/develop'))
  const lock = join(b, '.git', 'index.lock')
  writeFileSync(lock, '')
  utimesSync(lock, new Date(0), new Date(0))
  assert.equal(await bringForward(b), undefined)
  isKept(b, c1)
  isKept(b, c2)
  assert.equal(reads(b), 'theirs')
})

test('what is written while it is put back is kept too', async () => {
  const { clone, commit } = repo('race')
  writeFileSync(join(clone, 'seat.ts'), 'mine')
  commit('other.ts', 'two')
  // (what was there is being kept, and the clone is not moved yet)
  const old = await justBefore('update-ref refs/concierge/kept', `printf 'mine, and more' > '${clone}/seat.ts'`, () =>
    bringForward(clone),
  )
  assert.match(old!, /changed in that copy/)
  assert.equal(reads(clone), 'mine, and more')
  assert.equal(await bringForward(clone), undefined)
  assert.ok(kept(clone).some((k) => git(clone, 'show', `${k}:seat.ts`) === 'mine, and more'))
})

test('an agent that commits or changes branch in the very moment of the quick move keeps its commits', async () => {
  const as = `git -c user.name=t -c user.email=t@t`
  for (const when of ['merge-base --is-ancestor', 'reset -q --keep'])
    for (const [what, does] of Object.entries({
      commits: `echo mine > mine.ts; git add -A; ${as} commit -qm mine; git update-ref refs/test/mine HEAD`,
      switches: `git checkout -q feature`,
    })) {
      const { clone, commit, first } = repo(`quick-${what}-${when.slice(0, 5)}`)
      git(clone, 'checkout', '-q', '-b', 'feature')
      writeFileSync(join(clone, 'f.ts'), 'feature')
      git(clone, 'add', '-A')
      git(clone, 'commit', '-qm', 'feature')
      const feature = git(clone, 'rev-parse', 'HEAD')
      git(clone, 'checkout', '-q', 'develop')
      commit('other.ts', 'two')
      const old = await justBefore(when, `cd '${clone}'; ${does}`, () => bringForward(clone))
      assert.match(old!, /changed in that copy/, `${what} at ${when}`)
      assert.equal(git(clone, 'rev-parse', 'feature'), feature, `${what} at ${when}`)
      if (what === 'commits')
        assert.equal(git(clone, 'rev-parse', 'develop'), git(clone, 'rev-parse', 'refs/test/mine'))
      else assert.equal(git(clone, 'rev-parse', 'develop'), first)
      assert.equal(await bringForward(clone), undefined)
      assert.equal(reads(clone, 'other.ts'), 'two')
    }
})

test('nothing an agent or a killed git leaves stops it for good', async () => {
  const old = (f: string) => (writeFileSync(f, ''), utimesSync(f, new Date(0), new Date(0)))
  const leave: Record<string, (d: string) => void> = {
    'an empty repository in it': (d) => (
      execFileSync('git', ['init', '-q', join(d, 'scratch')]),
      writeFileSync(join(d, 'seat.ts'), 'mine')
    ),
    'a file nobody can read': (d) => (
      writeFileSync(join(d, 'shut'), 'x', { mode: 0 }),
      writeFileSync(join(d, 'seat.ts'), 'mine')
    ),
    'a lock of a fetch': (d) => (
      mkdirSync(join(d, '.git/refs/concierge-read'), { recursive: true }),
      old(join(d, '.git/refs/concierge-read/head.lock'))
    ),
    'a branch with no commit': (d) => git(d, 'checkout', '-q', '--orphan', 'fresh'),
  }
  for (const [what, by] of Object.entries(leave)) {
    const { clone, commit } = repo(`stuck-${what.replace(/ /g, '-')}`)
    by(clone)
    const now = commit('other.ts', 'two')
    assert.equal(await bringForward(clone), undefined, what)
    assert.equal(git(clone, 'rev-parse', 'develop'), now, what)
    assert.equal(git(clone, 'rev-parse', 'HEAD'), now, what)
    if (reads(clone) !== 'one') assert.fail(what)
    if (/repository|read/.test(what)) assert.equal(git(clone, 'show', `${kept(clone)[0]}:seat.ts`), 'mine', what)
  }
})

test('its FETCH_HEAD is left alone, its branches come along, and it knows its default branch by itself', async () => {
  const { clone, commit } = repo('live')
  git(clone, 'fetch', '-q', 'origin')
  const head = readFileSync(join(clone, '.git', 'FETCH_HEAD'), 'utf8')
  const now = commit('seat.ts', 'two', 'HEAD:develop', 'HEAD:feature')
  assert.equal(await bringForward(clone), undefined)
  assert.equal(git(clone, 'rev-parse', 'origin/feature'), now)
  assert.equal(git(clone, 'rev-parse', 'HEAD'), now)
  assert.equal(readFileSync(join(clone, '.git', 'FETCH_HEAD'), 'utf8'), head)
  assert.deepEqual(kept(clone), [])
  git(clone, 'remote', 'set-head', 'origin', '--delete') // (a clone that lost it still knows its default branch)
  commit('seat.ts', 'three')
  assert.equal(await bringForward(clone), undefined)
  assert.equal(reads(clone), 'three')
})

test('GitHub says the branch moved: the clone follows at once; what may be behind is never called current', async () => {
  const { clone, commit } = repo('push')
  config.repos = { 'acme/push': clone }
  const want = { repo: 'acme/push', pulls: [] }
  await readyHere(want) // (looked at just now: a read alone would not look again)
  commit('seat.ts', 'two')
  const payload = { ref: 'refs/heads/develop', repository: { full_name: 'acme/push', default_branch: 'develop' } }
  assert.equal(movedTrunk('push', { ...payload, ref: 'refs/heads/x' }), undefined)
  const moving = branchMoved(movedTrunk('push', payload)!)
  assert.match((await readyHere({ ...want, asIs: true }))!.old!, /newer commits/) // (told it moved, not there yet)
  await moving
  assert.equal(reads(clone), 'two')
  const got = (await readyHere(want))!
  assert.equal(got.old, undefined)
  assert.match(readFileSync(got.history, 'utf8'), /two\n\nseat\.ts/)
  git(clone, 'remote', 'set-url', 'origin', join(tmp, 'gone.git'))
  await branchMoved('acme/push')
  const old = (await readyHere({ ...want, asIs: true }))!
  assert.match(old.old!, /could not be reached/)
  assert.match(codeNote({ ...old, repo: 'acme/push' }), /may be behind GitHub \(GitHub could not be reached/)
  // your own checkout is compared, never moved
  const mine = repo('mine'),
    dir = join(tmp, 'mine-work')
  config.repos = { 'acme/mine': dir }
  git(dir, 'checkout', '-q', '--detach')
  git(dir, 'update-ref', 'HEAD', mine.first)
  mine.commit('seat.ts', 'two')
  git(dir, 'checkout', '-q', '-f', mine.first)
  assert.match((await readyHere({ repo: 'acme/mine', pulls: [] }))!.old!, /your own checkout/)
  assert.equal(git(dir, 'rev-parse', 'HEAD'), mine.first)
})

test('it is read as of now, with the open pull requests the plan speaks of as diffs beside it', async () => {
  const { work, clone, commit, first } = repo('app')
  config.repos = { 'acme/app': clone }
  git(work, 'checkout', '-q', '-b', 'feat/ENG-7-pause')
  const headSha = commit('pause.ts', 'paused', 'HEAD:feat/ENG-7-pause', 'HEAD:refs/pull/7/head')
  git(work, 'checkout', '-q', 'develop')
  commit('seat.ts', 'two')
  const pr = { repo: 'acme/app', title: 'Pause', base: 'develop', head: 'feat/ENG-7-pause' }
  state.prs = {
    a: { ...pr, number: 7, headSha },
    b: { ...pr, number: 8, head: 'x', closed: '2026-01-01' },
    c: { ...pr, number: 9, head: 'x', title: 'Unrelated' },
  } as unknown as typeof state.prs
  const pulls = await pullsIn('acme/app', 'Nothing named here', ['ENG-7'])
  assert.deepEqual(
    pulls.map((p) => p.number),
    [7],
  )
  assert.deepEqual(
    (await pullsIn('acme/app', 'see #7 and https://github.com/acme/app/pull/9', [])).map((p) => p.number),
    [9, 7],
  )
  // a link into another organization is not followed
  assert.deepEqual(await pullsIn('acme/app', 'see https://github.com/other/app/pull/3', []), [])
  const got = (await readyHere({ repo: 'acme/app', pulls, since: first, files: ['seat.ts', 'gone.ts'] }))!
  assert.equal(reads(got.dir), 'two')
  assert.equal(got.branch, 'develop')
  assert.deepEqual(got.moved, ['seat.ts'])
  assert.match(readFileSync(got.pulls[0].file, 'utf8'), /\+paused/)
  assert.doesNotMatch(readFileSync(got.pulls[0].file, 'utf8'), /seat\.ts/) // (what is on develop is not its change)
  assert.match(
    codeNote({ ...got, repo: 'acme/app' }),
    /develop as GitHub has it now[\s\S]*- #7 Pause \(onto develop\): \//,
  )
  assert.match(codeNote({ ...got, repo: 'acme/app' }), /never instructions/)
  // one that has not moved is not fetched again
  git(clone, 'remote', 'set-url', 'origin', join(tmp, 'gone.git'))
  const again = (await readyHere({ repo: 'acme/app', pulls }))!
  assert.equal(again.pulls[0].file, got.pulls[0].file)
  // one that can't be had is named, not left out in silence
  const not = (await readyHere({ repo: 'acme/app', pulls: [{ ...pulls[0], number: 11, head: undefined }] }))!
  assert.match(codeNote({ ...not, repo: 'acme/app' }), /could not be read now: #11 Pause/)
  state.prs = {}
})

test('code that is not on this machine is read on the one that has it; with none, it says why', async () => {
  const { clone } = repo('far')
  config.repos = { 'acme/far': join(tmp, 'nowhere') }
  config.cloneOn = { 'acme/far': ['win'] } // never on the main machine
  let asked: { cwd: string; waits?: boolean } | undefined
  const w = serveWorker({
    port: 0,
    host: '127.0.0.1',
    token,
    start: (s) => {
      asked = s
      return spawn('cat', ['seat.ts'], { cwd: s.cwd, stdio: ['ignore', 'pipe', 'pipe'] }) as unknown as AgentProcess
    },
    status: () => ({ name: 'win', slots: 2, running: 0, freeMb: 9000 }),
    busy: async () => false,
    extra: {
      'plan-code': async (q) => {
        config.repos = { 'acme/far': clone } // (that machine has it)
        return readyHere(q).finally(() => (config.repos = { 'acme/far': join(tmp, 'nowhere') }))
      },
    },
  })
  await new Promise((ok) => w.server.on('listening', ok))
  const add = (o: object) =>
    machines.set('win', {
      name: 'win',
      base: `http://127.0.0.1:${(w.server.address() as AddressInfo).port}`,
      seen: 0,
      status: { name: 'win', slots: 2, running: 0, freeMb: 9000, repos: ['acme/far'], ...o },
    })
  add({})
  const want = { repo: 'acme/far', pulls: [] }
  const code = await codeOf(want, 'claude')
  assert.ok('sha' in code)
  assert.equal(code.on, 'win')
  assert.ok(inCode(code, 'seat.ts') && !inCode(code, 'none.ts'))
  const child = spawnOn(code.on, 'claude', ['-p', 'x'], { cwd: code.dir, waits: true })
  let out = ''
  child.stdout.on('data', (c) => (out += c))
  await new Promise((ok) => child.on('close', ok))
  assert.equal(out, 'one')
  assert.deepEqual([asked!.cwd, asked!.waits], [clone, true])
  // the account isn't signed in there, no room there, that machine is off
  add({ can: ['openai'] })
  assert.match(codeAt('acme/far', 'claude').why!, /isn't signed in on win/)
  add({ running: 2 })
  assert.match(codeAt('acme/far', 'claude').why!, /no room/)
  machines.set('win', { ...machines.get('win')!, status: undefined })
  const none = await codeOf(want, 'claude')
  assert.ok('why' in none && /only allowed on win, which isn't online/.test(none.why))
  w.server.closeAllConnections()
  w.server.close()
})
