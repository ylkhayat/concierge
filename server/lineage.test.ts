// What a follower took from a change log, against that log after its machine started from an older copy of its state.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  against,
  forked,
  newestFirst,
  replaced,
  rewritten,
  sameDatabase,
  takenBack,
  untold,
  sameLine,
} from './lineage.ts'

test('a follower ahead of a log that did not fork: the log went back', () => {
  const at = (epoch: string, head: number, theirs: string | undefined, seq: number) =>
    against({ epoch, head }, { epoch: theirs, seq })
  assert.equal(at('e', 100, 'e', 120), 'ahead')
  assert.equal(at('e', 120, 'e', 120), 'in') // in step
  assert.equal(at('e', 150, 'e', 120), 'in') // the follower is behind: the usual
  assert.equal(at('new', 0, 'e', 120), 'in') // another log (a database made anew): compared whole
  assert.equal(at('e', 0, undefined, 0), 'in') // a follower that has nothing of it yet
  // once its machine took a newer state, it is the same database one time on: a copy from before is older, however far it went
  assert.equal(at('e', 900, 'e/1', 4), 'ahead')
  assert.equal(at('e/1', 3, 'e/1', 4), 'ahead')
  assert.equal(at('e/1', 0, 'e', 120), 'in') // (made by the version before, which says no more: the follower compares whole)
  assert.equal(against({ head: 80 }, { epoch: 'e', seq: 3 }), 'ahead') // the copy is from before the first follower
})

test('a log that goes on from a copy tells who took what the copy lacks, however far it has gone since', () => {
  const log = { epoch: forked('e', 100), head: 5000 }
  assert.equal(against(log, { epoch: 'e', seq: 100 }), 'in') // all of it was in the copy
  assert.equal(against(log, { epoch: 'e', seq: 101 }), 'ahead')
  assert.equal(against(log, { epoch: log.epoch, seq: 4000 }), 'in') // it took these after the copy: the same line
  // from the same copy a second time: what came after the first time is lost as well
  const again = { epoch: forked('e', 100), head: 100 }
  assert.equal(against(again, { epoch: log.epoch, seq: 4000 }), 'ahead')
  // and from a copy made on the line after the first: a follower that never took that line lacks what this copy has
  const later = { epoch: forked(log.epoch, 3000), head: 3000 }
  assert.equal(against(later, { epoch: log.epoch, seq: 4000 }), 'ahead')
  assert.equal(against(later, { epoch: 'e', seq: 2000 }), 'apart')
  assert.equal(against(later, { epoch: 'e', seq: 90 }), 'in')
})

test('a state taken back knows a machine that had still more of what was lost', () => {
  const log = forked('e', 100)
  const now = { epoch: takenBack('e', 150), head: 130 }
  assert.equal(against(now, { epoch: 'e', seq: 150 }), 'in') // the one it was taken from
  assert.notEqual(against(now, { epoch: 'e', seq: 180 }), 'in') // one that was off then, and had more
  assert.notEqual(against(now, { epoch: log, seq: 120 }), 'in') // one that took what was done on the copy
  assert.equal(against({ epoch: log, head: 9000 }, { epoch: now.epoch, seq: 5 }), 'ahead') // a copy from before, again
  assert.equal(against({ epoch: replaced(log), head: 10 }, { epoch: 'e', seq: 180 }), 'in')
})

test('the newest is the one on the latest line, then the one further along it', () => {
  const line = forked('e', 100)
  const all = [
    { epoch: 'e', seq: 300 },
    { epoch: line, seq: 120 },
    { epoch: line, seq: 140 },
    { epoch: 'e/1', seq: 9 },
  ]
  assert.deepEqual(
    all.sort(newestFirst).map((t) => t.seq),
    [9, 140, 120, 300],
  )
})

test('started twice from one copy with nothing written in between, a follower ahead of the copy is still only ahead', () => {
  const twice = { epoch: forked(forked('e', 100), 100), head: 130 }
  assert.equal(against(twice, { epoch: 'e', seq: 150 }), 'ahead')
  assert.equal(against(twice, { epoch: 'e', seq: 100 }), 'in')
  // something was written between the two: it never took that
  assert.equal(against({ epoch: forked(forked('e', 100), 104), head: 130 }, { epoch: 'e', seq: 150 }), 'apart')
  // after a replacement the numbers are others': the same one twice is chance, and says nothing
  const replacedSince = { epoch: forked(takenBack('e', 100), 100), head: 100 }
  assert.equal(against(replacedSince, { epoch: 'e', seq: 150 }), 'apart')
})

test('changes lost without a copy are told by the numbers alone, until the log is marked', () => {
  const log = { epoch: 'e', head: 505 },
    theirs = { epoch: 'e', seq: 510 }
  assert.ok(untold(log, theirs))
  assert.ok(!untold({ epoch: 'e', head: 510 }, theirs)) // in step: the usual
  assert.ok(!untold({ epoch: 'e', head: 900 }, theirs))
  assert.ok(!untold({ epoch: 'other', head: 3 }, theirs))
  const marked = forked('e', 505)
  assert.ok(!untold({ epoch: marked, head: 505 }, theirs))
  assert.equal(against({ epoch: marked, head: 505 }, theirs), 'ahead')
  assert.equal(against({ epoch: marked, head: 5000 }, theirs), 'ahead') // however far it goes on
})

test('a database that took a newer state is never mistaken for the time it did so before', () => {
  const first = replaced('e'),
    second = replaced('e') // from the same old copy, a second time
  assert.notEqual(first, second)
  assert.ok(sameDatabase(first, 'e') && sameDatabase(first, second) && !sameDatabase(first, 'other'))
  assert.equal(against({ epoch: first, head: 5 }, { epoch: 'e', seq: 180 }), 'in') // compared whole
  assert.equal(against({ epoch: 'e', head: 900 }, { epoch: first, seq: 2 }), 'ahead') // a copy from before
})

test('a log that lost its last changes and worked on past them is told by the change itself, not by its number', () => {
  const taken = { epoch: 'e', mark: 'as taken' }
  assert.ok(rewritten({ epoch: 'e', mark: 'another' }, taken))
  assert.ok(!rewritten({ epoch: 'e', mark: 'as taken' }, taken))
  // nothing to compare: a version that sends none, a change no longer in the log
  assert.ok(!rewritten({ epoch: 'e', mark: 'another' }, { epoch: 'e' }))
  assert.ok(!rewritten({ epoch: 'e' }, taken))
  // another database's numbers, or this one's from before it took another state whole
  assert.ok(!rewritten({ epoch: 'other', mark: 'another' }, taken))
  assert.ok(!rewritten({ epoch: 'e/1', mark: 'another' }, taken))
  assert.ok(!rewritten({ epoch: 'e', mark: 'another' }, { mark: 'as taken' }))
  // a fork after that change: still the same line up to it
  assert.ok(rewritten({ epoch: forked('e', 100), mark: 'another' }, taken))
})

test('two identities are of one line when nothing took the place of the database in between', () => {
  assert.ok(sameLine('e', 'e') && sameLine('e/2', forked('e/2', 5)))
  assert.ok(!sameLine('e', 'e/1') && !sameLine('e/1', 'f/1'))
})
test('a database that holds again, from another machine, what it had lost: whoever took no more of it than that one follows on, one that took more is known', () => {
  const mine = forked('e/3', 40),
    now = takenBack('e/1', 100, mine)
  assert.ok(now.startsWith('e/4/'))
  assert.equal(against({ epoch: now, head: 130 }, { epoch: 'e/1', seq: 100 }), 'in')
  assert.equal(against({ epoch: now, head: 130 }, { epoch: 'e/1', seq: 80 }), 'in')
  assert.equal(against({ epoch: now, head: 130 }, { epoch: 'e/1', seq: 101 }), 'apart')
  // its own numbers were used again by then: they say nothing about what was taken before
  assert.ok(!rewritten({ epoch: now, mark: 'another' }, { epoch: 'e/1', mark: 'as taken' }))
})
