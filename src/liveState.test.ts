import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity } from '../server/runner.ts'
import { byFeed, grown, KEEP, merged, names, patched, touches } from './liveState.ts'

const line = (n: number, text = `line ${n}`): Activity =>
  ({ at: new Date(1_700_000_000_000 + n * 1000).toISOString(), kind: 'text', text }) as Activity

test('a patch keeps what it does not name: the same objects, so their rows are not drawn again', () => {
  const a = { id: 'a', n: 1 },
    b = { id: 'b', n: 1 },
    c = { id: 'c', n: 1 }
  const next = patched([a, b, c], { set: [{ id: 'b', n: 2 }], del: [], order: ['a', 'b', 'c'] })
  assert.equal(next[0], a)
  assert.equal(next[2], c)
  assert.deepEqual(next[1], { id: 'b', n: 2 })
})

test('a patch removes, adds and reorders', () => {
  const a = { id: 'a' },
    b = { id: 'b' },
    c = { id: 'c' }
  assert.deepEqual(
    patched([a, b, c], { set: [{ id: 'd' }], del: ['a'], order: ['d', 'c', 'b'] }).map((x) => x.id),
    ['d', 'c', 'b'],
  )
  // an id the order names that nobody has is left out, and one the order leaves out goes
  assert.deepEqual(
    patched([a, b], { set: [], del: [], order: ['b', 'zz'] }).map((x) => x.id),
    ['b'],
  )
})

test('a patch that changes nothing gives the list back itself', () => {
  const list = [{ id: 'a' }, { id: 'b' }]
  assert.equal(patched(list, { set: [], del: [], order: ['a', 'b'] }), list)
  assert.equal(patched(list, { set: [list[1]], del: [], order: ['a', 'b'] }), list)
})

test('a feed grows by the lines that came, and keeps its newest', () => {
  const feed = [line(1), line(2)]
  assert.equal(grown(feed, []), feed)
  assert.deepEqual(
    grown(feed, [line(3)]).map((a) => a.text),
    ['line 1', 'line 2', 'line 3'],
  )
  const long = Array.from({ length: KEEP }, (_, i) => line(i))
  const g = grown(long, [line(KEEP), line(KEEP + 1)])
  assert.equal(g.length, KEEP)
  assert.equal(g.at(-1)!.text, `line ${KEEP + 1}`)
  assert.equal(g[0].text, 'line 2')
})

test('a read keeps the lines that came while it was under way, once', () => {
  const got = [line(1), line(2), line(3)]
  // line 3 came over the stream too (the answer already has it); line 4 came after the answer was made
  const whole = merged('pr', got, [line(3), line(4)])
  assert.deepEqual(
    whole.map((a) => a.text),
    ['line 1', 'line 2', 'line 3', 'line 4'],
  )
})

test('the line that says how many came before learns its feed', () => {
  const first = { ...line(0), earlier: 40 } as Activity
  const whole = merged('ticket:AC-1', [first, line(1)], [])
  assert.equal((whole[0] as Activity & { feedId?: string }).feedId, 'ticket:AC-1')
  const plain = line(1)
  assert.equal(merged('x', [plain], [])[0], plain) // a plain first line is left as it is
})

test('a burst is sorted by feed, in the order it came', () => {
  const by = byFeed([
    { id: 'a', a: line(1) },
    { id: 'b', a: line(2) },
    { id: 'a', a: line(3) },
  ])
  assert.deepEqual([...by.keys()], ['a', 'b'])
  assert.deepEqual(
    by.get('a')!.map((x) => x.text),
    ['line 1', 'line 3'],
  )
})

test('a path names its read, the same read with a query, and what is under it', () => {
  assert.ok(names('/plans', '/plans'))
  assert.ok(names('/plans', '/plans?team=AC'))
  assert.ok(names('/plans', '/plans/p1/rules'))
  assert.ok(names('/exec/r1/', '/exec/r1/helpers'))
  assert.ok(names('/stacks/drive?pr=a', '/stacks/drive?pr=a&x=1'))
  assert.ok(!names('/load', '/loads'), 'a name ends where a part of the path ends')
  assert.ok(!names('/plans/p1', '/plans'))
})

test('=path names that one read, whatever its query, and nothing under it', () => {
  assert.ok(names('=/plans', '/plans'))
  assert.ok(names('=/plans', '/plans?team=AC'))
  assert.ok(!names('=/plans', '/plans/p1/rules'))
  assert.ok(names('=/runs?days=7', '/runs?days=7'))
  assert.ok(!names('=/runs?days=7', '/runs?days=2'))
})

test('a reader that follows a path hears what is said about it, under it and over it', () => {
  assert.ok(touches(['/runs'], ['/runs']))
  assert.ok(touches(['/runs/r1'], ['/runs']), 'something under what it follows')
  assert.ok(touches(['/'], ['/usage/accounts']), 'everything (the stream came back)')
  assert.ok(touches(['=/infra'], ['/infra']))
  assert.ok(!touches(['=/infra'], ['/infra/disks']), 'one read alone is not the ones under it')
  assert.ok(!touches(['/load'], ['/runs']))
})
