import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whyEnded } from './outcome.ts'
import { NO_ROOM } from './worker.ts'

test('how a run ended is read from its words once, as a code', () => {
  assert.equal(whyEnded(undefined), undefined)
  assert.equal(whyEnded(`${NO_ROOM}: win is full`), 'no-room')
  assert.equal(whyEnded('lost the connection to mac mid-run (it went silent)'), 'network')
  assert.equal(whyEnded('The agent hung: no output for 20 minutes and nothing running under it'), 'network')
  assert.equal(whyEnded('getaddrinfo ENOTFOUND api.anthropic.com'), 'network')
  assert.equal(whyEnded('Failed to authenticate. Please run /login'), 'shut-out')
  assert.equal(whyEnded('Your credit balance is too low to access the API'), 'shut-out')
  assert.equal(whyEnded('exit 1', 'No conversation found with session ID 1234'), 'session-gone')
  assert.equal(whyEnded(undefined, 'No conversation found with session ID 1234'), 'session-gone')
  assert.equal(
    whyEnded(
      'exit 1',
      "Error: No session, task, or name matched 'a43c188b'. To resume by session or task ID: copilot --resume=<id>",
    ),
    'session-gone',
  ) // Copilot
  assert.equal(whyEnded('The tests failed'), 'other')
  // a full machine is never a dropped connection, though both speak of the machine: it must not count against the run
  assert.equal(whyEnded(`${NO_ROOM}: lost the connection to win`), 'no-room')
})

test('a failure that carries its code is read by the code, whatever its words say', () => {
  assert.equal(whyEnded('win is full', '', 'busy'), 'no-room') // the machine said so itself: no sentence to match
  assert.equal(whyEnded('the stream closed', '', 'lost'), 'network')
  assert.equal(whyEnded(undefined, '', 'lost'), undefined) // it didn't fail
  assert.equal(whyEnded('spawn claude ENOENT', '', 'ENOENT'), 'other') // a code of another kind decides nothing here
  assert.equal(whyEnded(`${NO_ROOM}: win is full`, '', undefined), 'no-room') // from an older worker, or a record kept before codes: by its words
})

test('a run that lost its connection waits a few seconds, then longer each time in a row, never the same as another', async () => {
  const { retryDelay } = await import('./outcome.ts')
  assert.deepEqual(
    [0, 1, 2].map((n) => retryDelay(n, 0.5)),
    [5000, 15000, 45000],
  )
  assert.equal(retryDelay(9, 0.5), 120_000) // two minutes at most
  assert.equal(retryDelay(0, 0), 3750)
  assert.equal(retryDelay(0, 1), 6250) // a quarter either way
  const some = new Set(Array.from({ length: 20 }, () => retryDelay(1)))
  assert.ok(some.size > 10 && [...some].every((ms) => ms >= 11_250 && ms <= 18_750))
})
