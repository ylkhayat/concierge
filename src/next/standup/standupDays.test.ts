import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Blocker, Did, Next } from '../../../server/standup.ts'
import {
  dayShort,
  markOfBlocker,
  markOfDid,
  markOfNext,
  planTitle,
  spanTitle,
  copyAll,
  copyPicked,
  dayWords,
  groupLines,
  groupReasons,
  inOrder,
  pickedWords,
  sinceWords,
  snapDay,
  stepDay,
  workdayAfter,
  type Line,
} from './standupDays.ts'

test('a day is said in words, with the day it counts from', () => {
  assert.equal(dayWords('2026-12-14'), 'Monday 14 Dec')
  assert.equal(sinceWords('2026-12-14'), 'since Friday')
  assert.equal(sinceWords('2026-12-15'), 'since Monday')
  assert.equal(dayWords('2026-12-01'), 'Tuesday 1 Dec')
  assert.equal(dayShort('2026-12-14'), 'Mon 14 Dec')
})

test('stepping skips the weekend and stops at today', () => {
  assert.equal(stepDay('2026-12-14', -1, '2026-12-14'), '2026-12-11') // Monday back: Friday
  assert.equal(stepDay('2026-12-11', 1, '2026-12-14'), '2026-12-14') // Friday forward: Monday
  assert.equal(stepDay('2026-12-14', 1, '2026-12-14'), '2026-12-14') // no day to come
  assert.equal(stepDay('2026-12-02', -1, '2026-12-14'), '2026-12-01')
  assert.equal(workdayAfter('2026-12-31'), '2027-01-01')
})

test('a day picked in the calendar becomes the standup that covers it', () => {
  assert.equal(snapDay('2026-12-12', '2026-12-14'), '2026-12-14') // a Saturday: Monday's
  assert.equal(snapDay('2026-12-12', '2026-12-11'), '2026-12-11') // …but never past today
  assert.equal(snapDay('2026-12-20', '2026-12-14'), '2026-12-14')
  assert.equal(snapDay('2026-12-10', '2026-12-14'), '2026-12-10')
})

const line = (id: string, project?: string): Line => ({ id, title: id, what: '', mark: 'done', project })
test('lines group by project, the busiest first, side quests last, order kept inside', () => {
  const g = groupLines([
    line('A-1', 'Small'),
    line('S-1'),
    line('B-1', 'Big'),
    line('B-2', 'Big'),
    line('A-2', 'Small'),
    line('B-3', 'Big'),
  ])
  assert.deepEqual(
    g.map((x) => x.name),
    ['Big', 'Small', undefined],
  )
  assert.deepEqual(
    inOrder(g).map((x) => x.id),
    ['B-1', 'B-2', 'B-3', 'A-1', 'A-2', 'S-1'],
  )
  assert.deepEqual(groupLines([]), [])
})

test('the picked count', () => {
  assert.equal(pickedWords(0), '')
  assert.equal(pickedWords(2), '2 to talk about')
})

const did: Did[] = [
  { id: 'AC-1', title: 'One', lead: 'Merged', url: 'u1' },
  { id: 'AC-2', title: 'Two', lead: 'Opened a pull request for' },
]
const blockers: Blocker[] = [{ id: 'AC-3', title: 'Three', why: 'CI is red on #3', kind: 'ci' }]
const next: Next[] = [{ kind: 'start', id: 'AC-2', title: 'Two' }]
test('a copy of the picked says only those tickets; a copy of all says everything', () => {
  const some = copyPicked(did, blockers, next, new Set(['AC-2']))
  assert.match(some, /Opened a pull request for AC-2/)
  assert.match(some, /Start on AC-2/)
  assert.doesNotMatch(some, /AC-1|AC-3/)
  const all = copyAll(did, blockers, next, { did: ['A call'] })
  assert.match(all, /\[AC-1\]\(u1\)/)
  assert.match(all, /- A call/)
  assert.match(all, /CI is red on #3/)
})

test('the first column is named by its span, the last by its day', () => {
  assert.equal(spanTitle('2026-12-14'), 'Since Friday')
  assert.equal(spanTitle('2026-12-15'), 'Yesterday')
  assert.equal(spanTitle('2026-12-11'), 'Yesterday')
  assert.equal(planTitle('2026-12-14', '2026-12-14'), 'Today')
  assert.equal(planTitle('2026-12-11', '2026-12-14'), 'Friday')
})

test('what happened, why it is blocked and what is next each get an icon', () => {
  assert.equal(markOfDid('Merged'), 'merged')
  assert.equal(markOfDid('Opened a pull request'), 'opened')
  assert.equal(markOfDid('Got approval'), 'approved')
  assert.equal(markOfDid('Worked in the review feedback'), 'feedback')
  assert.equal(markOfDid('Fixed'), 'done')
  assert.equal(markOfBlocker('answer'), 'question')
  assert.equal(markOfBlocker('ci'), 'ci')
  assert.equal(markOfNext('pickup'), 'pickup')
})

test('rows sit under why they are there, what you can act on first, the project order kept inside', () => {
  const l = (id: string, mark: Parameters<typeof groupReasons>[0][number]['mark'], project?: string) => ({
    id,
    title: id,
    what: '',
    mark,
    project,
  })
  const g = groupReasons([
    l('a', 'waiting', 'P'),
    l('b', 'question'),
    l('c', 'waiting', 'Q'),
    l('d', 'ci', 'Q'),
    l('e', 'waiting', 'Q'),
  ])
  assert.deepEqual(
    g.map((r) => [r.mark, r.lines.map((x) => x.id)]),
    [
      ['question', ['b']],
      ['ci', ['d']],
      ['waiting', ['c', 'e', 'a']],
    ],
  )
  assert.deepEqual(groupReasons([]), [])
})
