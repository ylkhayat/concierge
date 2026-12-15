import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity } from '../../lib.ts'
import { clock, lastLines, lineOf, newSince, nextSlide, placeOf, SLIDES } from './slides.ts'

const SHEETS = ['explain', 'stack', 'description'] as const

test('a URL opens a slide, and a sheet over it; the old tabs and the picture open the Board', () => {
  assert.deepEqual(placeOf(undefined, SHEETS), { slide: 'activity' })
  assert.deepEqual(placeOf('activity', SHEETS), { slide: 'activity' })
  for (const old of ['overview', 'intent', 'understanding', 'picture', 'board'])
    assert.deepEqual(placeOf(old, SHEETS), { slide: 'board' })
  assert.deepEqual(placeOf('explain', SHEETS), { slide: 'activity', sheet: 'explain' })
  assert.deepEqual(placeOf('stack', SHEETS), { slide: 'activity', sheet: 'stack' })
  // a sheet this page doesn't have, or a word it doesn't know: the activity
  assert.deepEqual(placeOf('stack', ['ticket'] as const), { slide: 'activity' })
  assert.deepEqual(placeOf('nonsense', SHEETS), { slide: 'activity' })
})

test('Explain is the right-most slide: a PR opens it by URL, a page without it (a ticket) never does', () => {
  assert.deepEqual(SLIDES, ['activity', 'board', 'explain'])
  assert.deepEqual(placeOf('explain', ['stack', 'description'] as const, true), { slide: 'explain' })
  assert.deepEqual(placeOf('explain', ['stack'] as const), { slide: 'activity' }) // (no such slide here)
  assert.deepEqual(placeOf('board', ['stack'] as const, true), { slide: 'board' })
})
test('← and → move to the slide beside, stopping at the ends; a page without Explain ends at the Board', () => {
  const yes = { explain: true },
    no = { explain: false }
  assert.equal(nextSlide('activity', 1, yes), 'board')
  assert.equal(nextSlide('board', 1, yes), 'explain')
  assert.equal(nextSlide('explain', 1, yes), 'explain')
  assert.equal(nextSlide('explain', -1, yes), 'board')
  assert.equal(nextSlide('activity', -1, yes), 'activity')
  assert.equal(nextSlide('board', 1, no), 'board')
  assert.equal(nextSlide('explain', -1, no), 'activity')
})

const a = (x: Partial<Activity>): Activity => ({ at: '2026-12-14T10:00:00Z', kind: 'text', text: '', ...x })

test('a line of the activity in a few plain words', () => {
  assert.deepEqual(lineOf(a({ kind: 'tool', tool: 'Read', text: 'server/a.ts' })), {
    kind: 'tool',
    text: 'Read server/a.ts',
  })
  assert.deepEqual(lineOf(a({ kind: 'text', text: '**Checked**: see [the ticket](https://x)' })), {
    kind: 'said',
    text: 'Checked: see the ticket',
  })
  assert.deepEqual(lineOf(a({ kind: 'result', text: '## Done\n\n- one\n- two\n\n```ts\nx\n```' })), {
    kind: 'done',
    text: 'one two',
  })
  assert.deepEqual(lineOf(a({ kind: 'section', text: 'Revise' })), { kind: 'run', text: 'Revise started' })
  assert.equal(lineOf(a({ kind: 'text', text: '   ' })), undefined)
})

test('the last lines, newest last, skipping what says nothing', () => {
  const feed = [
    a({ kind: 'tool', tool: 'Read', text: '1', at: '1' }),
    a({ kind: 'text', text: '', at: '2' }),
    a({ kind: 'tool', tool: 'Grep', text: '3', at: '3' }),
    a({ kind: 'you', text: 'go on', at: '4' }),
  ]
  assert.deepEqual(
    lastLines(feed, 2).map((l) => l.text),
    ['Grep 3', 'go on'],
  )
  assert.equal(lastLines(feed, 4).length, 3)
})

test('the clock and what is new', () => {
  assert.equal(clock(45_000), '45s')
  assert.equal(clock(80_000), '1m 20s')
  assert.equal(clock(2 * 3600_000 + 5 * 60_000), '2h 05m')
  assert.equal(clock(-5), '0s')
  const feed = [a({ kind: 'section' }), a({}), a({}), a({})]
  assert.equal(newSince(feed, undefined), 0)
  assert.equal(newSince(feed, 1), 2)
  assert.equal(newSince(feed, 5), 0)
})
