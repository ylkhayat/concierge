import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addTurn, conclude, dropTurn, heldOf, sendHeld, threadsIn, viewOf, type Ledger } from './threads.ts'

const block = (o: unknown) => 'done\n```deck-next\n' + JSON.stringify(o) + '\n```\n'

test('threads: a turn is held until the turns of the PR are sent together, once', () => {
  const l: Ledger = {}
  assert.equal(addTurn(l, 'o/r#7', 11, '   '), undefined)
  addTurn(l, 'o/r#7', 11, 'keep it separate')
  addTurn(l, 'o/r#7', 12, "won't fix:\nout of scope")
  addTurn(l, 'o/r#8', 30, 'another PR')
  assert.equal(heldOf(l, 'o/r#7').length, 2)
  const sent = sendHeld(l, 'o/r#7', (t) => (t === 11 ? 'invoice.ts:88' : undefined))!
  assert.equal(sent.count, 2)
  assert.match(sent.text, /- thread 11 \(invoice\.ts:88\):\n {2}- keep it separate/)
  assert.match(sent.text, /- thread 12:\n {2}- won't fix: out of scope/)
  assert.equal(heldOf(l, 'o/r#7').length, 0)
  assert.equal(sendHeld(l, 'o/r#7'), undefined)
  assert.equal(heldOf(l, 'o/r#8').length, 1)
})

test('threads: a held turn can be taken back, a sent one cannot', () => {
  const l: Ledger = {}
  addTurn(l, 'o/r#7', 11, 'a')
  const id = l['o/r#7:11'].turns[0].id
  sendHeld(l, 'o/r#7')
  assert.equal(dropTurn(l, 'o/r#7', 11, id), undefined)
  addTurn(l, 'o/r#7', 11, 'b')
  assert.ok(dropTurn(l, 'o/r#7', 11, l['o/r#7:11'].turns[1].id))
  assert.equal(l['o/r#7:11'].turns.length, 1)
})

test('threads: the closing block answers per thread id; what is not a thread or a known state is left out', () => {
  const list = threadsIn(
    block({
      threads: [
        { id: 11, state: 'Fixed', summary: 'Reads the pause window now' },
        { id: 12, state: 'wont fix', follows: 11 },
        { id: 'x', state: 'fixed' },
        { id: 13, state: 'resolved' },
      ],
    }),
  )
  assert.deepEqual(list, [
    { id: 11, state: 'fixed', summary: 'Reads the pause window now' },
    { id: 12, state: 'wont-fix', follows: 11 },
  ])
  assert.deepEqual(threadsIn('no block'), [])
})

test("threads: a conclusion is the agent's; a turn of yours after it makes it old until the agent answers again", () => {
  const l: Ledger = {}
  addTurn(l, 'o/r#7', 11, 'a')
  sendHeld(l, 'o/r#7')
  conclude(l, 'o/r', [{ id: 11, state: 'fixed', summary: 's' }], { only: 7 })
  assert.equal(viewOf(l, 'o/r#7')!['11'].concluded!.stale, undefined)
  addTurn(l, 'o/r#7', 11, 'no, the other way')
  const v = viewOf(l, 'o/r#7')!['11']
  assert.equal(v.concluded!.stale, true)
  assert.deepEqual(
    v.turns.map((t) => t.held),
    [undefined, true],
  )
  conclude(l, 'o/r', [{ id: 11, state: 'answered' }], { only: 7 })
  assert.equal(viewOf(l, 'o/r#7')!['11'].concluded!.stale, undefined)
})

test("threads: a PR's run speaks for its own PR only; a stack's run names the PR of each", () => {
  const l: Ledger = {}
  conclude(
    l,
    'o/r',
    [
      { id: 1, state: 'fixed', pr: 9 },
      { id: 2, state: 'fixed' },
    ],
    { only: 7 },
  )
  assert.deepEqual(Object.keys(l), ['o/r#7:2'])
  conclude(l, 'o/r', [
    { id: 3, state: 'open', pr: 9 },
    { id: 4, state: 'open' },
  ])
  assert.deepEqual(Object.keys(l).sort(), ['o/r#7:2', 'o/r#9:3'])
  assert.equal(viewOf(l, 'o/r#1'), undefined)
})
