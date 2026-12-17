import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asked, ended, output, placed, requeued, since, spawned, starts, timing } from './startTimes.ts'

test('a start is kept stage by stage: its wait, its prompt, its process, its first line and first word', async () => {
  placed('a/b#1', 'reply', 1000, undefined, 1040)
  asked('a/b#1', 1050)
  spawned('a/b#1', undefined, 1090)
  assert.equal(output('a/b#1', false, 1400), undefined) // the tool is up: not its first word yet
  const s = output('a/b#1', true, 2100)!
  assert.deepEqual(
    { ...s, at: undefined },
    {
      key: 'a/b#1',
      kind: 'reply',
      at: undefined,
      waitMs: 40,
      prepMs: 10,
      spawnMs: 40,
      firstLineMs: 310,
      firstWordMs: 1010,
      totalMs: 1100,
    },
  )
  assert.equal(timing('a/b#1'), false) // counted once: what it says afterwards is not a start
  assert.equal(output('a/b#1', true, 2200), undefined)
  const all = starts()
  assert.equal(all.starts[0].key, 'a/b#1')
  assert.equal(all.summary['reply here'].totalMs, 1100)
})

test('a run on another machine keeps what that machine took to start it; one that never got to a word says why', async () => {
  placed('exec:r1', 'exec', 5000, 'win', 5000)
  asked('exec:r1', 5001)
  spawned('exec:r1', undefined, 5031)
  spawned('exec:r1', 12, 5040) // the machine took it, then said what its spawn took
  const s = ended('exec:r1', 'busy')!
  assert.equal(s.on, 'win')
  assert.equal(s.spawnMs, 30)
  assert.equal(s.workerMs, 12)
  assert.equal(s.ended, 'busy')
  assert.equal(s.totalMs, undefined)
  assert.equal(starts().summary['exec elsewhere'].started, 0)
})

test("a wait counts from when it was asked for, or last put back in the queue: never from a run's first asking days ago", () => {
  assert.equal(since({ queuedAt: '2026-12-01T10:00:00.000Z' }), Date.parse('2026-12-01T10:00:00.000Z'))
  assert.equal(
    since({ queuedAt: '2026-12-01T10:00:00.000Z', endedAt: '2026-12-01T10:05:00.000Z' }),
    Date.parse('2026-12-01T10:05:00.000Z'),
  )
  requeued('a/b#2', 9000) // run again by hand: its record keeps the old times
  placed('a/b#2', 'review', 1000, undefined, 9100)
  assert.equal(ended('a/b#2', 'answered', true, 9500)!.waitMs, 100)
})

test('a start says where it stands until its first word', async () => {
  const { stageOf } = await import('./startTimes.ts')
  assert.equal(stageOf('s/t#1'), undefined)
  placed('s/t#1', 'exec', 100, undefined, 110)
  assert.equal(stageOf('s/t#1'), 'preparing')
  asked('s/t#1', 120)
  assert.equal(stageOf('s/t#1'), 'starting')
  spawned('s/t#1', undefined, 130)
  assert.equal(stageOf('s/t#1'), 'reading')
  output('s/t#1', true, 200)
  assert.equal(stageOf('s/t#1'), undefined)
})
