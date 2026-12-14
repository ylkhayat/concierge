import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import { boardHint, boardOps, dropBoardHint, withoutBoard } from '../shared/board.ts'
import { TicketWords, Words } from '../shared/api.ts'
import { fromAgent, proseOf } from './next.ts'
import { parseLine } from './runner.ts'

const ops = [
  { op: 'focus', at: 'server/billing/invoice.ts' },
  { op: 'box', id: 'b1', in: 'change', title: 'Proration rule', text: 'One rule, read by both', keep: true },
  { op: 'note', at: 'checks', text: 'Red on the head commit' },
  { op: 'link', from: 'b1', to: 'checks', label: 'breaks' },
  { op: 'remove', id: 'old' },
]
const reply = (block: unknown, after = '') => `The rule now lives in \`server/billing/invoice.ts\`.\n\n\`\`\`board\n${JSON.stringify(block)}\n\`\`\`${after}`

test('the board block is read as operations, each checked, and cut from what is shown', () => {
  const text = reply([...ops, { op: 'teleport', at: 'x' }, { op: 'box', id: 'b2', title: 'no parent' }, 'nonsense'])
  assert.deepEqual(boardOps(text), ops) // the unknown op, the box without `in` and the string are dropped
  assert.equal(withoutBoard(text), 'The rule now lives in `server/billing/invoice.ts`.\n')
  assert.equal(proseOf(text), 'The rule now lives in `server/billing/invoice.ts`.')
  // none, or one that does not parse: nothing
  assert.equal(boardOps('No block here.'), undefined)
  assert.equal(boardOps('```board\n[not json\n```'), undefined)
  // at most eight
  assert.equal(boardOps(reply(Array.from({ length: 12 }, (_, i) => ({ op: 'focus', at: `k${i}` }))))?.length, 8)
})

test('a board block after the deck-next block still leaves the decisions readable, and neither is shown', () => {
  const next = '\n\n```deck-next\n{"steps":[{"text":"Fix the test","kind":"do"}]}\n```'
  const text = `Done.${next}\n\n\`\`\`board\n[{"op":"focus","at":"checks"}]\n\`\`\``
  const r = fromAgent(text)
  assert.equal(r.text, 'Done.')
  assert.equal(r.steps?.steps[0]?.text, 'Fix the test')
  assert.equal(proseOf(text), 'Done.')
})

test('a feed line carries the operations beside its text (the text and the result alike)', () => {
  const at = '2026-12-14T10:00:00.000Z'
  const said = parseLine(JSON.stringify({ timestamp: at, type: 'assistant', message: { content: [{ type: 'text', text: reply(ops.slice(0, 2)) }] } }))
  assert.equal(said[0].text, 'The rule now lives in `server/billing/invoice.ts`.')
  assert.deepEqual(said[0].board, ops.slice(0, 2))
  const end = parseLine(JSON.stringify({ timestamp: at, type: 'result', result: reply(ops.slice(2, 3)), total_cost_usd: 0.1 }))
  assert.equal(end[0].kind, 'result')
  assert.ok(!end[0].text.includes('```board'))
  assert.deepEqual(end[0].board, ops.slice(2, 3))
  // a line without a block has no field at all
  assert.equal('board' in parseLine(JSON.stringify({ timestamp: at, type: 'assistant', message: { content: [{ type: 'text', text: 'Plain.' }] } }))[0], false)
})

test('the routes take an old body and a new one; the Board note goes only to the agent', () => {
  // an old page (no board) and a new one (board with keys) both pass; a board that is not what we expect is never refused
  for (const S of [Words, TicketWords]) {
    assert.ok(v.safeParse(S, { text: 'fix it' }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: { keys: ['change', 'checks'] } }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: true }).success)
    assert.ok(v.safeParse(S, { text: 'fix it', board: { keys: 'nope', more: 1 } }).success)
  }
  assert.equal(boardHint(undefined), '')
  assert.equal(boardHint(true), '')
  assert.equal(boardHint({ keys: 'nope' }), '')
  const hint = boardHint({ keys: ['change', 'checks', 'server/billing/invoice.ts', 'change'] })
  assert.match(hint, /```board/)
  assert.match(hint, /change, checks, server\/billing\/invoice\.ts\./) // each key once
  // the feed shows your words as you wrote them, wherever the note sits among the other notes
  const words = 'Why does the invoice skip it?'
  assert.equal(dropBoardHint(words + hint), words)
  assert.equal(dropBoardHint(`About #3, from the person: ${words}${hint}\n\n(Said on #3: part of the same work.)`), `About #3, from the person: ${words}\n\n(Said on #3: part of the same work.)`)
  assert.equal(dropBoardHint(words), words)
})
