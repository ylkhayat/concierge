import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity } from '../../lib.ts'
import { clock, lastLines, lineOf, newSince, nextSlide, placeOf, SLIDES } from './slides.ts'

const PANES = ['check', 'stack', 'description'] as const

test('a URL opens a slide, and a pane over it; the old tabs, the picture and Explain open the Board', () => {
  assert.deepEqual(placeOf(undefined, PANES), { slide: 'activity' })
  assert.deepEqual(placeOf('activity', PANES), { slide: 'activity' })
  for (const old of ['overview', 'domain', 'intent', 'understanding', 'picture', 'explain', 'board'])
    assert.deepEqual(placeOf(old, PANES), { slide: 'board' })
  assert.deepEqual(placeOf('explain', ['stack'] as const), { slide: 'board' }) // (a ticket's old link too)
  assert.deepEqual(placeOf('stack', PANES), { slide: 'activity', pane: 'stack' })
  // a pane this page doesn't have, or a word it doesn't know: the activity
  assert.deepEqual(placeOf('stack', ['ticket'] as const), { slide: 'activity' })
  assert.deepEqual(placeOf('nonsense', PANES), { slide: 'activity' })
})

test('two slides, the Activity and the Board; ← and → move to the one beside, stopping at the ends', () => {
  assert.deepEqual(SLIDES, ['activity', 'board'])
  assert.equal(nextSlide('activity', 1), 'board')
  assert.equal(nextSlide('board', 1), 'board')
  assert.equal(nextSlide('board', -1), 'activity')
  assert.equal(nextSlide('activity', -1), 'activity')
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
