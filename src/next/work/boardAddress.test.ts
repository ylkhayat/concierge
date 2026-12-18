import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressesOf, addressOf, attrsOf, keyOfId } from '../../../shared/boardAddress.ts'

// the PR DA-1566 style board: problem, a solution with input / process (5 steps) / output, an outcome, a review thread
const tech = [
  { key: 'work', title: 'DA-1566' },
  { key: 'problem', parent: 'work', title: 'Problem' },
  { key: 'solution', parent: 'work', title: 'Solution' },
  { key: 'solution/given', parent: 'solution', title: 'Input' },
  { key: 'solution/process', parent: 'solution', title: 'Process' },
  ...[0, 1, 2, 3, 4].map((i) => ({ key: `solution/process/${i}`, parent: 'solution/process', title: `Step ${i}` })),
  { key: 'solution/process/4/f0', parent: 'solution/process/4', title: 'UPSTREAM.md' },
  { key: 'solution/gives', parent: 'solution', title: 'Output' },
  { key: 'outcome', parent: 'work', title: 'Outcome' },
  { key: 'outcome/better', parent: 'outcome', title: 'Better' },
  { key: 'thread:8700', parent: 'solution/process/1', title: 'A thread' },
]

test('an id is the semantic path of the key; a numeric segment is 1-based (step-N under process)', () => {
  assert.equal(addressOf('problem'), 'problem')
  assert.equal(addressOf('solution/process'), 'solution.process')
  assert.equal(addressOf('solution/process/4'), 'solution.process.step-5')
  assert.equal(addressOf('outcome/next/0'), 'outcome.next.1')
  assert.equal(addressOf('thread:8700'), 'thread.8700')
  assert.equal(addressOf('solution/gives/check/CI Build (mac)'), 'solution.gives.check.ci-build-mac')
})

test('addresses carry the positional meaning: ordinal among siblings and the chain from the root', () => {
  const a = new Map(addressesOf(tech).map((x) => [x.id, x]))
  const s5 = a.get('solution.process.step-5')!
  assert.equal(s5.ord, 5)
  assert.deepEqual(s5.pos, [1, 2, 2, 5]) // root > 2nd of work (solution) > 2nd of solution (process) > 5th
  assert.equal(s5.parent, 'solution.process')
  assert.equal(s5.depth, 3)
  assert.deepEqual(a.get('outcome')!.pos, [1, 3])
  assert.equal(a.get('solution.process.step-5.f0')?.ord, 1)
})

test('ids are unique and stable: the same board gives the same addresses, a clash is marked', () => {
  const x = addressesOf(tech),
    y = addressesOf([...tech])
  assert.deepEqual(x, y)
  assert.equal(new Set(x.map((a) => a.id)).size, x.length)
  const clash = addressesOf([{ key: 'a/b-c' }, { key: 'a/b/c' }, { key: 'a.b' }, { key: 'a:b' }])
  assert.equal(new Set(clash.map((a) => a.id)).size, 4)
})

test('the same node has the same id under either lens and whatever is drilled: only what is drawn changes position', () => {
  const biz = [
    { key: 'work' },
    { key: 'problem', parent: 'work' },
    { key: 'solution', parent: 'work' },
    { key: 'solution/journey', parent: 'solution' },
    { key: 'outcome', parent: 'work' },
  ]
  const t = new Map(addressesOf(tech).map((a) => [a.key, a.id])),
    b = new Map(addressesOf(biz).map((a) => [a.key, a.id]))
  for (const k of ['work', 'problem', 'solution', 'outcome']) assert.equal(t.get(k), b.get(k))
  assert.equal(b.get('solution/journey'), 'solution.journey')
  // a node whose parent is not drawn has no address
  assert.equal(addressesOf([{ key: 'x/y', parent: 'x' }]).length, 0)
})

test('the id maps back to the key, and the DOM attributes hold both meanings', () => {
  const as = addressesOf(tech)
  assert.equal(keyOfId(as).get('solution.process.step-2'), 'solution/process/1')
  assert.deepEqual(attrsOf(as.find((a) => a.id === 'outcome')!), {
    'data-node': 'outcome',
    'data-path': '1.3',
    'data-ord': 3,
  })
})
