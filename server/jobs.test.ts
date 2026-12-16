import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'
import { Jobs } from './jobs.ts'

const dir = () => mkdtempSync(join(tmpdir(), 'rd-jobs-'))
let t = Date.parse('2026-01-05T10:00:00.000Z')
const clock = () => t
const open = (file: string, machine = 'a') => {
  const db = new StateDb(file)
  return { db, jobs: new Jobs(db, () => machine, clock) }
}

test('enqueue: one active job per kind and key; a finished one may be made again, or deduped for a while', () => {
  const { jobs } = open(join(dir(), 's.db'))
  const a = jobs.enqueue('wake', 'k', { n: 1 })
  const b = jobs.enqueue('wake', 'k', { n: 2 })
  assert.equal(a.created, true)
  assert.equal(b.created, false)
  assert.equal(b.job.id, a.job.id)
  assert.deepEqual(b.job.payload, { n: 1 })
  assert.equal(jobs.enqueue('other', 'k', {}).created, true) // another kind, another job
  const [c] = jobs.claim({ kinds: ['wake'] })
  jobs.complete(c.id)
  assert.equal(jobs.enqueue('wake', 'k', {}).created, true) // done: new work
  const [d] = jobs.claim({ kinds: ['wake'] })
  jobs.complete(d.id)
  const e = jobs.enqueue('wake', 'k', {}, { dedupeMs: 60_000 })
  assert.equal(e.created, false) // done a moment ago: counts as that one
  t += 61_000
  assert.equal(jobs.enqueue('wake', 'k', {}, { dedupeMs: 60_000 }).created, true)
})

test('claim: two machines on one file never take the same job', () => {
  const file = join(dir(), 's.db')
  const a = open(file, 'a'),
    b = open(file, 'b')
  for (let i = 0; i < 6; i++) a.jobs.enqueue('x', `k${i}`, i)
  const got: string[] = []
  for (let i = 0; i < 6; i++) {
    for (const m of [a, b]) got.push(...m.jobs.claim({ kinds: ['x'] }).map((j) => `${m.jobs.machine()}:${j.key}`))
  }
  assert.equal(got.length, 6)
  assert.equal(new Set(got.map((g) => g.split(':')[1])).size, 6)
  assert.ok(got.some((g) => g.startsWith('a')) && got.some((g) => g.startsWith('b')))
  // and the one who doesn't hold it can't finish it
  const [j] = a.jobs.list({ kind: 'x' }).filter((x) => x.owner === 'a')
  assert.equal(b.jobs.complete(j.id), false)
  assert.equal(a.jobs.complete(j.id), true)
  a.db.close()
  b.db.close()
})

test('a crashed owner is reclaimed after its lease, a beating one is not', () => {
  const file = join(dir(), 's.db')
  const a = open(file, 'a'),
    b = open(file, 'b')
  a.jobs.enqueue('x', 'k', {}, { maxAttempts: 2 })
  const [j] = a.jobs.claim({ kinds: ['x'], leaseMs: 10_000 })
  t += 5_000
  assert.equal(a.jobs.beat(j.id, 10_000), true)
  t += 8_000 // 13 s after the claim, 8 s after the beat
  assert.equal(b.jobs.claim({ kinds: ['x'] }).length, 0)
  t += 5_000 // the lease ran out
  const [again] = b.jobs.claim({ kinds: ['x'] })
  assert.equal(again.id, j.id)
  assert.equal(again.owner, 'b')
  assert.equal(again.attempts, 2)
  assert.equal(a.jobs.complete(j.id), false) // the old owner's result is not taken
  assert.equal(a.jobs.beat(j.id), false)
  // its second owner dies too: attempts used up, so it fails for good
  t += 61_000
  assert.equal(a.jobs.claim({ kinds: ['x'] }).length, 0)
  assert.equal(a.jobs.get(j.id)?.state, 'failed')
  assert.match(a.jobs.get(j.id)!.error!, /lease of b/)
  a.db.close()
  b.db.close()
})

test('fail retries after a doubling backoff, up to the max; defer does not count an attempt', () => {
  const { jobs } = open(join(dir(), 's.db'))
  const { job } = jobs.enqueue('x', 'k', {}, { maxAttempts: 3, backoffMs: 1000 })
  assert.equal(jobs.claim({ kinds: ['x'] })[0].attempts, 1)
  assert.equal(jobs.fail(job.id, 'boom'), 'queued')
  assert.equal(jobs.claim({ kinds: ['x'] }).length, 0) // backing off
  t += 1000
  assert.equal(jobs.claim({ kinds: ['x'] })[0].attempts, 2)
  assert.equal(jobs.fail(job.id, 'boom'), 'queued')
  t += 1999
  assert.equal(jobs.claim({ kinds: ['x'] }).length, 0) // 2 s now
  t += 1
  assert.equal(jobs.claim({ kinds: ['x'] })[0].attempts, 3)
  assert.equal(jobs.fail(job.id, 'boom'), 'failed')
  assert.equal(jobs.get(job.id)?.error, 'boom')
  assert.equal(jobs.stats().failed, 1)
  const d = jobs.enqueue('x', 'd', {}).job
  jobs.claim({ kinds: ['x'] })
  assert.equal(jobs.defer(d.id, 500), true)
  assert.equal(jobs.get(d.id)?.attempts, 0)
})

test('a scheduled job is not claimed before its time', () => {
  const { jobs } = open(join(dir(), 's.db'))
  jobs.enqueue('x', 'later', {}, { runAt: t + 60_000 })
  jobs.enqueue('x', 'now', {}, {})
  assert.deepEqual(jobs.stats(), { queued: 1, scheduled: 1, running: 0, failed: 0, mine: 0 })
  assert.deepEqual(
    jobs.claim({ kinds: ['x'], limit: 5 }).map((j) => j.key),
    ['now'],
  )
  t += 60_000
  assert.deepEqual(
    jobs.claim({ kinds: ['x'], limit: 5 }).map((j) => j.key),
    ['later'],
  )
})

test('a job outlives a restart: reopen the file, what was queued is still there and what this machine held is let go', () => {
  const file = join(dir(), 's.db')
  const one = open(file)
  one.jobs.enqueue('wake', 'queued', { text: 'hi' })
  one.jobs.enqueue('run', 'held', {})
  one.jobs.enqueue('wake', 'held-wake', {})
  one.jobs.claim({ kinds: ['run'] })
  one.jobs.claim({ kinds: ['wake'], key: 'held-wake' })
  one.db.close()
  const two = open(file)
  assert.equal(two.jobs.stats().mine, 2)
  assert.equal(two.jobs.recover(['run'], 'done'), 1) // a run's own state is its truth: the lease is just let go
  assert.equal(two.jobs.byKey('run', 'held')?.state, 'done')
  assert.equal(two.jobs.recover(), 1) // a wake is run again
  assert.deepEqual(
    two.jobs
      .claim({ kinds: ['wake'], limit: 5 })
      .map((j) => j.key)
      .sort(),
    ['held-wake', 'queued'],
  )
  assert.equal(
    two.jobs.byKey('wake', 'queued')?.payload && (two.jobs.byKey('wake', 'queued')!.payload as { text: string }).text,
    'hi',
  )
  two.db.close()
})

test('rows replicate to a follower by their time; a newer local copy and a second active key are left alone', () => {
  const holder = open(join(dir(), 'h.db'), 'holder'),
    follower = open(join(dir(), 'f.db'), 'follower')
  holder.jobs.enqueue('wake', 'k', { n: 1 })
  const [j] = holder.jobs.claim({ kinds: ['wake'] })
  const first = holder.jobs.changedSince(0)
  assert.equal(follower.jobs.apply(first), 1)
  assert.equal(follower.jobs.get(j.id)?.owner, 'holder')
  assert.equal(follower.jobs.apply(first), 0) // again: nothing new
  const seen = first.at(-1)!.updated
  assert.deepEqual(holder.jobs.changedSince(seen), [])
  holder.jobs.complete(j.id)
  const next = holder.jobs.changedSince(seen)
  assert.equal(next.length, 1)
  follower.jobs.apply(next)
  assert.equal(follower.jobs.get(j.id)?.state, 'done')
  // a beat is not a change: nothing to send
  holder.jobs.enqueue('wake', 'k2', {})
  const [k2] = holder.jobs.claim({ kinds: ['wake'] })
  const mark = holder.jobs.get(k2.id)!.updated
  t += 1000
  holder.jobs.beat()
  assert.deepEqual(holder.jobs.changedSince(mark), [])
  // the follower takes over: the holder's lease runs out, then the job is the new holder's to claim
  follower.jobs.apply(holder.jobs.changedSince(0))
  t += 61_000
  assert.equal(follower.jobs.claim({ kinds: ['wake'] })[0].id, k2.id)
  holder.db.close()
  follower.db.close()
})

test('busy and stats count what this machine holds, from the one table', () => {
  const file = join(dir(), 's.db')
  const a = open(file, 'a'),
    b = open(file, 'b')
  assert.equal(a.jobs.busy(), 0)
  a.jobs.enqueue('run', 'r1', {})
  a.jobs.enqueue('run', 'r2', {})
  const [r1] = a.jobs.claim({ kinds: ['run'] })
  b.jobs.claim({ kinds: ['run'] })
  assert.equal(a.jobs.busy(), 1)
  assert.equal(b.jobs.busy(), 1)
  assert.equal(a.jobs.stats().running, 2)
  a.jobs.complete(r1.id)
  assert.equal(a.jobs.busy(), 0)
  a.db.close()
  b.db.close()
})

test('sweep drops finished rows after a day and failed ones after a week', () => {
  const { jobs } = open(join(dir(), 's.db'))
  jobs.enqueue('x', 'a', {})
  const [a] = jobs.claim({ kinds: ['x'] })
  jobs.complete(a.id)
  jobs.enqueue('x', 'b', {}, { maxAttempts: 1 })
  const [b] = jobs.claim({ kinds: ['x'] })
  jobs.fail(b.id, 'no')
  t += 86_400_000 + 10
  jobs.sweep()
  assert.equal(jobs.get(a.id), undefined)
  assert.equal(jobs.get(b.id)?.state, 'failed')
  t += 7 * 86_400_000 + 10
  jobs.sweep()
  assert.equal(jobs.get(b.id), undefined)
})
