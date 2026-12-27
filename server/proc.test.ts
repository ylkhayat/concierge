import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { capture, CHILDREN_DIR, createRegistry, killTree, procInfo, startChild, sweepStale } from './proc.ts'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return procInfo(pid) !== undefined
  } catch {
    return false
  }
}
const until = async (f: () => boolean, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end && !f();) await new Promise((r) => setTimeout(r, 20))
}
const sleeper = () => {
  const c = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  c.unref()
  return c.pid!
}

test('capture: output, exit code, stderr, timeout, missing command', async () => {
  assert.deepEqual(await capture('sh', ['-c', 'printf out; printf err >&2']), { stdout: 'out', stderr: 'err' })
  await assert.rejects(capture('sh', ['-c', 'echo bad >&2; exit 3']), (e: any) => {
    assert.equal(e.code, 3)
    assert.equal(e.stderr, 'bad\n')
    assert.match(e.message, /Command failed: sh -c echo bad >&2; exit 3\nbad/)
    return true
  })
  await assert.rejects(
    capture('sleep', ['30'], { timeout: 200 }),
    (e: any) => e.killed === true && e.signal === 'SIGTERM',
  )
  await assert.rejects(capture('no-such-command-here'), (e: any) => e.code === 'ENOENT')
  assert.equal((await capture('sh', ['-c', 'echo $X'], { env: { X: 'hi', PATH: process.env.PATH } })).stdout, 'hi\n')
})

test('startChild: streams, close code, abort emits AbortError, kill ends the group', async () => {
  const c = startChild('sh', ['-c', 'echo a; echo b >&2; exit 4'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '',
    err = ''
  c.stdout!.on('data', (d) => (out += d))
  c.stderr!.on('data', (d) => (err += d))
  const code = await new Promise((r) => c.on('close', r))
  assert.deepEqual([out, err, code], ['a\n', 'b\n', 4])

  const ac = new AbortController()
  const k = startChild('sleep', ['60'], { signal: ac.signal })
  const pid = k.pid!
  const got = new Promise<any>((r) => k.on('error', r))
  const closed = new Promise((r) => k.on('close', r))
  ac.abort()
  assert.equal((await got).name, 'AbortError')
  await closed
  assert.equal(alive(pid), false)

  const bad = startChild('no-such-command-here', [])
  assert.equal(((await new Promise((r) => bad.on('error', r))) as any).code, 'ENOENT')
})

test('startChild: ending the child ends what it started', async () => {
  const c = startChild('sh', ['-c', 'sleep 60 & echo $!; wait'])
  const pid = await new Promise<number>((r) => c.stdout!.once('data', (d) => r(Number(String(d).trim()))))
  assert.equal(alive(pid), true)
  const closed = new Promise((r) => c.on('close', r))
  c.kill()
  await closed
  await until(() => !alive(pid))
  assert.equal(alive(pid), false)
})

test('startChild registers the child and forgets it on close', async () => {
  const c = startChild('sleep', ['60'])
  const reg = CHILDREN_DIR
  const file = () => readdirSync(reg).filter((n) => n === `${process.pid}.json`)
  assert.equal(file().length, 1)
  c.kill()
  await new Promise((r) => c.on('close', r))
  assert.equal(file().length, 0)
})

test('sweepStale kills a recorded child that is still the same process, and its group', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'))
  const pid = sleeper()
  const info = procInfo(pid)!
  assert.match(info.cmd, /sleep 60/)
  writeFileSync(
    join(dir, '999999.json'),
    JSON.stringify({ owner: { pid: 999999, start: 'x' }, children: [{ pid, ...info }] }),
  )
  assert.deepEqual(await sweepStale(dir, 2000), [pid])
  await until(() => !alive(pid))
  assert.equal(alive(pid), false)
  assert.deepEqual(readdirSync(dir), [])
})

test('sweepStale never kills a reused pid: the command no longer matches', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'))
  const pid = sleeper()
  const info = procInfo(pid)!
  const other = sleeper()
  writeFileSync(
    join(dir, '999999.json'),
    JSON.stringify({
      owner: { pid: 999999, start: 'x' },
      children: [
        { pid, start: info.start, cmd: 'claude -p something else' }, // same pid, a different command
        { pid: other, start: 'Thu Jan  1 00:00:00 1970', cmd: procInfo(other)!.cmd }, // same command, a different start
      ],
    }),
  )
  assert.deepEqual(await sweepStale(dir, 500), [])
  assert.equal(alive(pid), true)
  assert.equal(alive(other), true)
  await killTree(pid, 500)
  await killTree(other, 500)
})

test('sweepStale leaves the children of a server that is still running', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'))
  const pid = sleeper()
  const info = procInfo(pid)!
  const me = procInfo(process.pid)!
  writeFileSync(
    join(dir, `${process.pid}.json`),
    JSON.stringify({ owner: { pid: process.pid, start: me.start }, children: [{ pid, ...info }] }),
  )
  assert.deepEqual(await sweepStale(dir, 500), [])
  assert.equal(alive(pid), true)
  assert.equal(readdirSync(dir).length, 1)
  await killTree(pid, 500)
})

test('sweepStale finds nothing to do in a missing or broken registry', async () => {
  assert.deepEqual(await sweepStale(join(tmpdir(), 'no-such-registry-dir')), [])
  const dir = mkdtempSync(join(tmpdir(), 'sweep-'))
  writeFileSync(join(dir, '1.json'), '{not json')
  assert.deepEqual(await sweepStale(dir), [])
  assert.deepEqual(readdirSync(dir), [])
})

test('a registry writes and removes its own file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reg-'))
  const r = createRegistry(dir)
  const pid = sleeper()
  r.add(pid)
  assert.equal(readdirSync(dir).length, 1)
  r.remove(pid)
  assert.equal(readdirSync(dir).length, 0)
  process.kill(-pid, 'SIGKILL')
})

test("startChild: a start the system refuses (an argument too long) is an 'error' and then a 'close', as a missing command is", async () => {
  for (const [file, args, code] of [
    ['sh', ['-c', 'true', 'x'.repeat(8_000_000)], 'E2BIG'],
    ['no-such-command-here', [], 'ENOENT'],
  ] as const) {
    const c = startChild(file, args)
    const said: string[] = []
    c.on('error', (e: NodeJS.ErrnoException) => said.push(`error ${e.code}`))
    c.on('close', () => said.push('close'))
    await until(() => said.includes('close'))
    await new Promise((r) => setTimeout(r, 50))
    assert.deepEqual(said, [`error ${code}`, 'close'])
  }
})
