import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addNote, applyNotes, askFor, dropNote, heldOf, notesIn, sendHeld, viewOf, type Ledger } from './notes.ts'

const PR = 'acme/app#107'
const block = (notes: unknown) => `Done.\n\n\`\`\`deck-next\n${JSON.stringify({ state: 'done', notes })}\n\`\`\``

test('notes: yours are held, sent together with their box and id, and answered by id', () => {
  const l: Ledger = {}
  assert.equal(addNote(l, PR, 'solution/process/3', 'The seat is marked', '   '), undefined)
  const a = addNote(l, PR, 'solution/process/3', 'The seat is marked', 'Should this also clear the invite?')!,
    b = addNote(l, PR, 'problem', undefined, 'Mention the refund case.', new Date(Date.now() + 1000))!
  addNote(l, 'acme/app#9', 'problem', undefined, 'another pull request')
  assert.equal(heldOf(l, PR).length, 2)
  assert.deepEqual(
    viewOf(l, PR)!.map((n) => [n.id, n.held]),
    [
      [a, true],
      [b, true],
    ],
  )
  const sent = sendHeld(l, PR)!
  assert.equal(sent.count, 2)
  assert.match(sent.text, new RegExp(`note ${a} on box "solution/process/3" \\(The seat is marked\\): Should this`))
  assert.match(sent.text, new RegExp(`note ${b} on box "problem": Mention`))
  assert.equal(heldOf(l, PR).length, 0)
  assert.equal(sendHeld(l, PR), undefined) // nothing is sent twice
  // the agent answers one by id; an id of another pull request, or a state it made up, writes nothing
  const said = notesIn(
    block([
      { id: a, state: 'Needs you', text: 'Clearing it drops a pending invite: your call.' },
      { id: b, state: 'maybe' },
    ]),
  )
  assert.deepEqual(applyNotes(l, 'acme/app', said, { only: 107 }), [a])
  assert.deepEqual(applyNotes(l, 'acme/app', said, { only: 9 }), [])
  assert.equal(viewOf(l, PR)![0].answer?.state, 'needs-you')
  assert.equal(viewOf(l, PR)![1].answer, undefined)
})

test('notes: an answer goes alone and at once, the notes still held stay held', () => {
  const l: Ledger = {}
  const held = addNote(l, PR, 'problem', undefined, 'Mention the refund case.')!,
    said = addNote(l, PR, 'domain/questions/who-approves', 'Who approves?', 'The security team does.')!
  const sent = sendHeld(l, PR, new Date(), said)!
  assert.deepEqual([sent.ids, sent.count], [[said], 1])
  assert.match(
    sent.text,
    new RegExp(`note ${said} on box "domain/questions/who-approves" \\(Who approves\\?\\): The sec`),
  )
  assert.ok(!sent.text.includes('refund'))
  assert.deepEqual(
    heldOf(l, PR).map((n) => n.id),
    [held],
  )
})

test('notes: the agent leaves its own on a box, once; any note is yours to take off', () => {
  const l: Ledger = {}
  const mine = notesIn(
    block([
      { box: 'solution/process/1', text: 'Assumes the seat exists.' },
      { box: 'solution/process/1' },
      { text: 'no box' },
    ]),
  )
  assert.equal(mine.length, 1)
  const [id] = applyNotes(l, 'acme/app', mine, { only: 107 })
  assert.deepEqual(applyNotes(l, 'acme/app', mine, { only: 107 }), []) // the same words on the same box: not again
  assert.deepEqual(viewOf(l, PR), [
    { id, box: 'solution/process/1', by: 'agent', text: 'Assumes the seat exists.', at: l[id].at },
  ])
  // a stack's run names the pull request of each
  assert.equal(
    applyNotes(l, 'acme/app', notesIn(block([{ pr: 111, box: 'problem', text: 'Of the PR above.' }]))).length,
    1,
  )
  assert.equal(viewOf(l, 'acme/app#111')!.length, 1)
  assert.equal(dropNote(l, 'acme/app#9', id), undefined)
  assert.equal(dropNote(l, PR, id), id)
  assert.equal(viewOf(l, PR), undefined)
  assert.match(
    askFor(PR, 'solution/process/1', 'Pause on the member'),
    /box "solution\/process\/1" \(Pause on the member\) of #107/,
  )
  assert.deepEqual(notesIn('no block here'), [])
})
