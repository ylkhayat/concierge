import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardOf, linesOf, placeOld } from './card.ts'

const LONG_I =
  '**Problem** Teams removed members to save money.\n**Decision** A paused state on the seat, because billing only has to skip it.\n**Set aside** A cheaper seat (needs finance).\n**Constraints** Ships behind the `seats` flag.\n**Open** Does a paused seat count toward the minimum?'
const LONG_U =
  '**Before → after** Removing was the only way; now a seat can be paused.\n**The path** MemberRow → seats.ts → invoice.ts\n**Check this** Proration when a seat resumes mid-cycle.\n**Edges** A paused owner is refused.'

test("an agent's card is the card, as it wrote it", () => {
  const card = {
    status: 's',
    problem: 'p',
    chosen: { label: 'c', why: 'w' },
    setAside: [],
    watch: ['x'],
    sources: ['ticket'],
  }
  assert.equal(cardOf('intent', { status: 's', long: '**Problem** other', card }), card)
  const u = { status: 's', points: [{ text: 'a' }], edges: [] }
  assert.equal(cardOf('understanding', { status: 's', long: '', card: u }), u)
})

test('a quick Intent card: from its picture, and what the picture has no place for from its fields, else its labels', () => {
  const fork = {
    kind: 'fork' as const,
    problem: 'Lost data',
    chosen: { label: 'Pause', why: 'keeps it' },
    setAside: [{ label: 'Tier', why: 'pricing' }],
    open: ['Minimum seats?'],
  }
  assert.deepEqual(cardOf('intent', { status: 'Decided', long: LONG_I, diagram: fork }), {
    status: 'Decided',
    problem: 'Lost data',
    chosen: { label: 'Pause', why: 'keeps it' },
    setAside: [{ label: 'Tier', why: 'pricing' }],
    open: ['Minimum seats?'],
    within: 'Ships behind the seats flag.',
    watch: [],
    sources: [],
  })
  assert.equal(
    cardOf('intent', { status: 's', long: LONG_I, diagram: fork, within: 'Agreed in AC-198.' }).within,
    'Agreed in AC-198.',
  )
})

test('an old Intent card with no picture reads from its labels; "none" open is nothing open', () => {
  const c = cardOf('intent', { status: 's', long: LONG_I })
  assert.equal(c.problem, 'Teams removed members to save money.')
  assert.deepEqual(c.chosen, { label: '', why: 'A paused state on the seat, because billing only has to skip it.' })
  assert.deepEqual(c.open, ['Does a paused seat count toward the minimum?'])
  assert.deepEqual(cardOf('intent', { status: 's', long: '**Problem** x\n**Open** none' }).open, [])
  // nothing at all: every part is there, empty, so a page never meets a missing field
  assert.deepEqual(cardOf('intent', { status: 's', long: '' }), {
    status: 's',
    problem: '',
    chosen: { label: '', why: '' },
    setAside: [],
    open: [],
    watch: [],
    sources: [],
  })
})

test('a quick Understanding card: the first point is what changes, its steps follow by name', () => {
  const path = {
    kind: 'path' as const,
    before: 'Only Remove',
    after: 'A seat pauses',
    steps: [
      { label: 'Pause clicked', file: 'web/Row.tsx', detail: 'The row gets a Pause action.' },
      { label: 'Billing skips it', file: '', detail: 'The invoice counts active seats.' },
    ],
  }
  assert.deepEqual(cardOf('understanding', { status: 's', long: LONG_U, diagram: path }), {
    status: 's',
    points: [
      { text: 'A seat pauses' },
      { label: 'Pause clicked', text: 'The row gets a Pause action.', file: 'web/Row.tsx' },
      { label: 'Billing skips it', text: 'The invoice counts active seats.' },
    ],
    edges: ['A paused owner is refused.'],
    before: 'Only Remove',
    check: 'Proration when a seat resumes mid-cycle.',
  })
  // its own fields win over the labels
  const own = cardOf('understanding', {
    status: 's',
    long: LONG_U,
    diagram: path,
    check: 'The rounding.',
    edges: ['Trials.', 'Owners.'],
  })
  assert.equal(own.check, 'The rounding.')
  assert.deepEqual(own.edges, ['Trials.', 'Owners.'])
  // no picture: the labels
  assert.deepEqual(cardOf('understanding', { status: 's', long: LONG_U }).points, [
    { text: 'Removing was the only way; now a seat can be paused.' },
    { text: 'MemberRow → seats.ts → invoice.ts' },
  ])
  assert.deepEqual(cardOf('understanding', { status: 's', long: '' }), {
    status: 's',
    points: [{ text: '' }],
    edges: [],
  })
})

test("a line's id is its place in the card, not its words", () => {
  const i = cardOf('intent', {
    status: 's',
    long: LONG_I,
    diagram: {
      kind: 'fork',
      problem: 'Lost data',
      chosen: { label: 'Pause', why: 'keeps it' },
      setAside: [{ label: 'Tier', why: 'pricing' }],
      open: ['Minimum seats?'],
    },
  })
  assert.deepEqual(
    linesOf(i).map((l) => l.id),
    ['problem', 'chosen', 'aside:0', 'within', 'open:0'],
  )
  assert.equal(linesOf(i)[1].text, 'Pause. keeps it')
  const u = cardOf('understanding', { status: 's', long: LONG_U })
  assert.deepEqual(
    linesOf(u).map((l) => l.id),
    ['point:0', 'point:1', 'check', 'edge:0'],
  )
  // the same card, written again with other words: the same ids
  const again = cardOf('understanding', {
    status: 's',
    long: LONG_U.replace('Removing was', 'Deleting was').replace('Proration', 'Rounding'),
  })
  assert.deepEqual(
    linesOf(again).map((l) => l.id),
    linesOf(u).map((l) => l.id),
  )
})

test('remarks from the browser go to the line that says their words; one whose line is gone is kept apart', () => {
  const lines = [
    { id: 'problem', text: 'Teams removed members to save money.' },
    { id: 'chosen', text: 'Pause. Keeps everything the member made.' },
  ]
  const out = placeOld(
    lines,
    {},
    {
      'Teams removed members to save money.': 'Which teams?',
      'pause. keeps everything the member made.': 'ok',
      'A line that was rewritten since': 'still true?',
      empty: '  ',
    },
    'T',
  )
  assert.deepEqual(out, {
    problem: { text: 'Which teams?', on: 'Teams removed members to save money.', at: 'T' },
    chosen: { text: 'ok', on: 'pause. keeps everything the member made.', at: 'T' },
    'old:0': { text: 'still true?', on: 'A line that was rewritten since', at: 'T' },
  })
  // sent again (another tab, a retry): nothing twice; a line with a remark keeps its own
  assert.deepEqual(
    placeOld(
      lines,
      out,
      { 'Teams removed members to save money.': 'Which teams?', 'A line that was rewritten since': 'still true?' },
      'T2',
    ),
    out,
  )
  const kept = placeOld(
    lines,
    { problem: { text: 'mine', on: 'x', at: 'T0' } },
    { 'Teams removed members to save money.': 'older' },
    'T',
  )
  assert.equal(kept.problem.text, 'mine')
  assert.equal(kept['old:0'].text, 'older')
})
