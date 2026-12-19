import assert from 'node:assert/strict'
import test from 'node:test'
import { clear, definitelyGone, MIN_SPAN_MS, MIN_STRIKES, pickedAndGone, strike, type Strikes } from './skillGuard.ts'

test('a repository that is not there is gone; a network trouble never is', () => {
  for (const g of [
    "remote: Repository not found.\nfatal: repository 'https://github.com/a/b/' not found",
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    'fatal: Authentication failed for https://github.com/a/b/',
    'fatal: unable to access https://github.com/a/b/: The requested URL returned error: 404',
  ])
    assert.equal(definitelyGone(g), true, g)
  for (const t of [
    "fatal: unable to access 'https://github.com/a/b/': Could not resolve host: github.com",
    'fatal: unable to access: Connection timed out',
    'error: RPC failed; curl 56 OpenSSL SSL_read: connection reset',
    'fatal: the remote end hung up unexpectedly: early EOF',
    '',
  ])
    assert.equal(definitelyGone(t), false, t)
})

test('doubt becomes certain only after several checks over time, and one good answer ends it', () => {
  const m: Strikes = new Map()
  const t0 = 1_000_000
  for (let i = 0; i < MIN_STRIKES; i++) assert.equal(strike(m, 'a', t0 + i * 1000), false) // many, but all within a minute
  assert.equal(strike(m, 'a', t0 + MIN_SPAN_MS), true)
  clear(m, 'a')
  assert.equal(strike(m, 'a', t0 + 2 * MIN_SPAN_MS), false)
  assert.equal(strike(m, 'b', t0), false) // each source has its own
})

test('only what you picked that differs from the default and is not found goes back', () => {
  const defaults = { explain: 'explain-change', brief: 'brief-ticket', plan: 'plan-project' }
  const found = (s: string) => s === 'mine-ok'
  assert.deepEqual(
    pickedAndGone({ explain: 'gone-skill', brief: 'mine-ok', plan: 'plan-project', everyRun: ' ' }, defaults, found),
    ['explain'],
  )
  assert.deepEqual(pickedAndGone(undefined, defaults, found), [])
})
