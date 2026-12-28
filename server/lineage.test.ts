// What a follower took from a change log, against that log after its machine started from an older copy of its state.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { against, forked, newestFirst, replaced, takenBack } from './lineage.ts'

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
  const now = { epoch: takenBack(log, 'e', 150), head: 130 }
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
