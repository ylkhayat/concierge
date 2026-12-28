// What the one line of the Inbox says after half an hour away, counted from the records.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { state } from './store.ts'
import { awayAt, awayRead, hereNow, meanwhile, meanwhileNow } from './whileAway.ts'

const T = Date.parse('2026-01-10T12:00:00Z'),
  min = (n: number) => T + n * 60_000,
  at = (n: number) => new Date(min(n)).toISOString()

test('half an hour with no page in front of you is away; back, that time is kept until its line is read', () => {
  assert.equal(awayAt(T), undefined) // (never been here: nothing to be away from)
  hereNow(T)
  hereNow(min(29))
  assert.equal(awayAt(min(58)), undefined)
  assert.deepEqual(awayAt(min(60)), { from: at(29) })
  hereNow(min(209))
  assert.deepEqual(awayAt(min(209)), { from: at(29), to: at(209) })
  hereNow(min(210)) // (still here: what is told stays)
  assert.deepEqual(awayAt(min(211)), { from: at(29), to: at(209) })
  awayRead()
  assert.equal(awayAt(min(211)), undefined)
  assert.equal(meanwhileNow(min(211)), undefined)
  hereNow(min(300))
  assert.deepEqual(awayAt(min(300)), { from: at(210), to: at(300) }) // the next one starts over
  delete state.here
})

test('what ended then, from the runs and the pull requests: finished, failed, merged, approved', () => {
  const run = (ended: string, n: number, more = {}) => ({ ended, endedAt: at(n), work: 'pr:a/b#1', repo: 'a/b', ...more }) as never // prettier-ignore
  const pr = (more: object) => ({ repo: 'a/b', mine: true, ...more }) as never
  const m = meanwhile(
    { from: at(0), to: at(60) },
    [
      run('done', 10),
      run('done', 61),
      run('done', -1),
      run('done', 20, { work: undefined }),
      run('failed', 20, { work: undefined, repo: undefined }),
      run('cancelled', 20),
      { work: 'pr:a/b#1' },
    ],
    [
      pr({ merged: true, closedAt: at(5), approvedAt: at(4) }),
      pr({ merged: false, closedAt: at(5) }),
      pr({ merged: true, closedAt: at(5), mine: false }),
      pr({ approvedAt: at(30) }),
      pr({ approvedAt: at(-30) }),
    ],
  )
  assert.deepEqual(
    Object.entries(m).map(([k, v]) => [k, v.length]),
    [['finished', 1], ['failed', 1], ['merged', 1], ['approved', 1]], // prettier-ignore
  )
})
