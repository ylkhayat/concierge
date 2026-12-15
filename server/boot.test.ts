// The server starts. No other test loads server/index.ts (they load its parts), so a mistake in how the parts are put
// together (a name used before its module ran, a route file handed the wrong thing) showed only on a real start.
// Here it is started as a process of its own, with an empty home (no keys, no config, its own state) on a free port,
// and asked a few things.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => done(port))
    })
  })

test('the server starts in an empty home and answers', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-boot-'))
  for (const d of ['home', 'state', 'config']) mkdirSync(join(dir, d))
  const port = await freePort()
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: {
      PATH: process.env.PATH,
      HOME: join(dir, 'home'),
      XDG_STATE_HOME: join(dir, 'state'),
      XDG_CONFIG_HOME: join(dir, 'config'),
      CONCIERGE_PORT: String(port),
      DECK_STANDBY: '0',
      // as it runs for real: it serves the built pages too (where they were built: not in CI)
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  try {
    const until = Date.now() + 30_000
    while (!out.includes('Concierge on http') && child.exitCode === null && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100))
    assert.ok(out.includes('Concierge on http'), `it did not start:\n${out.slice(-2000)}`)
    for (const path of ['/api/plans', '/api/setup?light=1', '/api/linear/app', '/api/shared-keys']) {
      const r = await fetch(`http://127.0.0.1:${port}${path}`)
      assert.equal(r.status, 200, `${path} answered ${r.status}: ${(await r.text()).slice(0, 300)}`)
    }
    // the pages: a path relative to the file broke when the code moved a folder down, and every page answered 404
    if (existsSync(new URL('../dist/index.html', import.meta.url))) {
      const page = await fetch(`http://127.0.0.1:${port}/plans`)
      assert.equal(page.status, 200, `the page answered ${page.status}`)
      assert.match(page.headers.get('content-type') ?? '', /html/)
    }
    // still up after answering: nothing it scheduled at start threw
    await new Promise((r) => setTimeout(r, 500))
    assert.equal(child.exitCode, null, `it stopped:\n${out.slice(-2000)}`)
  } finally {
    child.kill('SIGKILL')
  }
})
