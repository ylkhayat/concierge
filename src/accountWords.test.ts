import assert from 'node:assert/strict'
import { test } from 'node:test'
import { at, nearest, seatSays, until } from './accountWords.ts'

const NOW = new Date(2027, 0, 1, 12, 0).getTime()
const win = (used: number, hours: number) => ({ used, resetsAt: NOW / 1000 + hours * 3600 })

test('an account says what is used of its session and when that restarts', () => {
  const windows = { five: win(0.41, 2.5), seven: win(0.33, 90) }
  assert.equal(seatSays({ usable: true, windows }, NOW), '41% used, restarts 14:30')
})
test('the week is said once it is the one about to stop the work, with its day', () => {
  const windows = { five: win(0.41, 2), seven: win(0.9, 69) }
  assert.equal(nearest(windows, NOW)?.week, true)
  assert.equal(seatSays({ usable: true, windows }, NOW), 'week 90% used, restarts Mon 09:00')
})
test('one that can’t work says why and until when; one that restarted has no old number; one with no window says nothing', () => {
  assert.equal(
    seatSays({ usable: false, why: 'at its limit', until: NOW + 3 * 3600_000 }, NOW),
    'at its limit, until 15:00',
  )
  assert.equal(seatSays({ usable: true, windows: { five: win(0.9, -1) } }, NOW), 'session restarted, not used since')
  assert.equal(seatSays({ usable: true }, NOW), undefined)
})
test('how long until then, and the time it is', () => {
  assert.deepEqual(
    [until(NOW + 130 * 60_000, NOW), until(NOW + 40 * 60_000, NOW), until(NOW + 72 * 3600_000, NOW)],
    ['2 h 10 min', '40 min', '3 days'],
  )
  assert.deepEqual([at(NOW + 3600_000, NOW), at(NOW + 13 * 3600_000, NOW)], ['13:00', '01:00']) // (tonight needs no day)
})
