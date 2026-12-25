import assert from 'node:assert/strict'
import { test } from 'node:test'
import { movedWords, sigOf, snapOf, standOf, type Dep } from './deps.ts'

const dep = (id: string, v: unknown, label = id): Dep => ({
  id,
  kind: 'setting',
  label,
  value: String(v),
  sig: sigOf(v),
})

test('what a thing rests on: the same while nothing moved, then changed or new, and nothing known with no snapshot', () => {
  const then = [dep('appetite', 6, 'Appetite'), dep('method', 'agile', 'Method')]
  const snap = snapOf(then)
  assert.deepEqual(
    standOf(then, snap).map((d) => d.state),
    ['same', 'same'],
  )
  const now = [dep('appetite', 4, 'Appetite'), dep('method', 'agile', 'Method'), dep('plan:x', 'Knows me', 'Knows me')]
  const stand = standOf(now, snap)
  assert.deepEqual(
    stand.map((d) => d.state),
    ['changed', 'same', 'new'],
  )
  assert.equal(movedWords(stand), 'Appetite (now: 4); Knows me (now: Knows me), new')
  assert.deepEqual(
    standOf(now, undefined).map((d) => d.state),
    ['same', 'same', 'same'],
  )
  // the same value is the same letters, whatever made it
  assert.equal(sigOf({ a: 1 }), sigOf({ a: 1 }))
  assert.notEqual(sigOf({ a: 1 }), sigOf({ a: 2 }))
})

test('a source is registered once; what is read while something is made is its dependencies; a response says what moved', async () => {
  const { depOf, restsOn, snapshotOf, source, tracked, tracking, uses } = await import('./deps.ts')
  const world: Record<string, number | undefined> = { a: 1, b: 2 }
  source('thing', (id) =>
    world[id] === undefined
      ? undefined
      : { label: `Thing ${id}`, value: String(world[id]), sig: sigOf(world[id]), where: { settings: 'x' } },
  )
  assert.equal((await depOf('thing:a'))!.label, 'Thing a')
  assert.equal(await depOf('nope:a'), undefined)
  // recorded, not listed: inside, across an await
  const { value, refs } = await tracked(async () => {
    uses('thing', 'a')
    await Promise.resolve()
    uses('thing', 'b')
    return 7
  })
  assert.equal(value, 7)
  assert.deepEqual(refs, ['thing:a', 'thing:b'])
  // outside nothing is recorded, and it is no error
  assert.equal(uses('thing', 'a'), 'thing:a')
  // the rest of a call
  const mine = await (async () => {
    const s = tracking()
    uses('thing', 'b')
    return s
  })()
  assert.deepEqual([...mine], ['thing:b'])
  const snap = await snapshotOf([...refs, 'nope:x'])
  assert.deepEqual(Object.keys(snap), ['thing:a', 'thing:b'])
  assert.deepEqual(await restsOn(undefined), { rests: [], stale: false })
  assert.equal((await restsOn(snap)).stale, false)
  world.a = 5
  world.b = undefined
  world.c = 3
  const r = await restsOn({ ...snap, 'old-kind:z': 'x' }, ['thing:c'])
  assert.equal(r.stale, true)
  assert.deepEqual(
    r.rests.map((x) => [x.id, x.state, x.value]),
    [
      ['thing:a', 'changed', '5'],
      ['thing:b', 'changed', 'gone'],
      ['thing:c', 'new', '3'],
    ],
  )
  assert.equal('sig' in r.rests[0], false)
})

test('a page shown a written thing is told when something it rests on moves: once, and only the pages that rest on it', async () => {
  const { movedPaths, restsOn, snapshotOf, source } = await import('./deps.ts')
  const world: Record<string, number> = { a: 1, b: 2 }
  let reads = 0
  source('w', (id) => (reads++, { label: id, sig: sigOf(world[id]) }))
  const one = await snapshotOf(['w:a']),
    both = await snapshotOf(['w:a', 'w:b'])
  await restsOn(one, [], '/x/one')
  await restsOn(both, [], '/x/both')
  await restsOn(both) // (no path: not watched)
  assert.deepEqual(await movedPaths(), [])
  world.b = 3
  reads = 0
  assert.deepEqual(await movedPaths(), ['/x/both'])
  assert.equal(reads, 2) // each reference read once, whatever rests on it
  assert.deepEqual(await movedPaths(), []) // said once
  world.a = 9
  assert.deepEqual((await movedPaths()).sort(), ['/x/both', '/x/one'])
  // a path nobody asked for in a while is forgotten
  world.a = 10
  assert.deepEqual(await movedPaths(Date.now() + 31 * 60_000), [])
})
