// An ask to join survives a restart: kept in a private file beside the state, taken back when the server starts again.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, statSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'join-keep-'))
process.env.CONCIERGE_FLEET = new URL('./testdata/fleet-test.mjs', import.meta.url).pathname
process.env.DECK_NAME = 'win'
process.env.HOLDER = 'win'
process.env.DECK_ROLE = 'primary'
const { STATE_DIR } = await import('./paths.ts')
mkdirSync(join(STATE_DIR, 'hosts'), { recursive: true })
writeFileSync(join(STATE_DIR, 'hosts', 'win.json'), JSON.stringify({ role: 'primary' }))
writeFileSync(join(STATE_DIR, 'worker-token'), 'k'.repeat(64) + '\n')
const j = await import('./join.ts')
const FILE = join(STATE_DIR, 'joins.json')

test('a waiting ask is kept in a private file without any key, and is there after a restart', async () => {
  const a = (await j.ask({ name: 'laptop' }, '127.0.0.1')) as { id: string; code: string; state: string }
  assert.equal(a.state, 'waiting')
  assert.equal(statSync(FILE).mode & 0o777, 0o600)
  assert.ok(!readFileSync(FILE, 'utf8').includes('k'.repeat(64)))
  j.restoreJoins(-1) // the server started again: the Map is gone, the file is read
  assert.deepEqual(
    j.waiting().map((w) => [w.id, w.name, w.code]),
    [[a.id, 'laptop', a.code]],
  )
  // the asking machine goes on waiting on the same id, and what you decide after the restart reaches it
  setTimeout(() => j.decide(a.id, true), 50)
  const s = (await j.status(a.id, '127.0.0.1', 10)) as { state: string; setup?: { key: string; name: string } }
  assert.deepEqual([s.state, s.setup?.name, s.setup?.key], ['approved', 'laptop', 'k'.repeat(64)])
  // the decision is kept too: another restart still answers it, and nothing waits any more
  j.restoreJoins(-1)
  assert.equal(j.waiting().length, 0)
  assert.equal(((await j.status(a.id, '127.0.0.1')) as { state: string }).state, 'approved')
  // and still only to the address that asked
  await assert.rejects(j.status(a.id, '100.1.1.1'), /no such ask/)
})

test('an old ask, a damaged file and a file with strange entries give nothing back', () => {
  const now = Date.now()
  const ok = { id: 'a1', name: 'fresh', ip: '127.0.0.1', code: '1234', at: now, state: 'waiting' }
  writeFileSync(
    FILE,
    JSON.stringify([
      { ...ok, id: 'old', at: now - 31 * 60_000 },
      { ...ok, id: 'bad-name', name: 'Bad Name' },
      { ...ok, id: 'bad-state', state: 'rooted' },
      null,
      7,
      { ...ok, extra: 'x', key: 'secret' },
    ]),
  )
  j.restoreJoins(-1)
  assert.deepEqual(
    j.waiting().map((w) => w.id),
    ['a1'],
  )
  writeFileSync(FILE, '{ not json')
  j.restoreJoins(-1)
  assert.equal(j.waiting().length, 0)
  writeFileSync(FILE, '{"a":1}')
  j.restoreJoins(-1)
  assert.equal(j.waiting().length, 0)
  writeFileSync(FILE, '[]')
  j.restoreJoins(-1)
  assert.equal(j.waiting().length, 0)
})
