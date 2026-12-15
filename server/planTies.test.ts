import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTies, tiedTo, tiesText } from './planTies.ts'

const plans = [
  { id: 'a', title: 'Billing', brief: 'Seats and invoices', ties: [{ to: 'b', kind: 'feeds' as const }] },
  { id: 'b', title: 'Reports', brief: 'Monthly revenue reports' },
  { id: 'c', title: 'Old billing', brief: 'The first try' },
  {
    id: 'd',
    title: 'Billing v2',
    brief: 'Again',
    ties: [
      { to: 'c', kind: 'supersedes' as const },
      { to: 'a', kind: 'needs' as const },
    ],
  },
]
const known = (id: string) => plans.some((p) => p.id === id)

test('ties are kept only when sound: a known kind, another plan that exists, each plan once', () => {
  assert.deepEqual(
    cleanTies(
      'a',
      [
        { to: 'a', kind: 'needs' },
        { to: 'zz', kind: 'needs' },
        { to: 'b', kind: 'blocks' },
        { to: 'b', kind: 'needs' },
        { to: 'b', kind: 'parallel' },
        'x',
      ],
      known,
    ),
    [{ to: 'b', kind: 'parallel' }],
  )
  assert.deepEqual(cleanTies('a', undefined, known), [])
})

test('a tie is read from both ends, in each end’s own words', () => {
  assert.deepEqual(
    tiedTo(plans[1], plans).map((t) => [t.title, t.says, t.mine]),
    [['Billing', 'is fed by', false]],
  )
  assert.deepEqual(
    tiedTo(plans[0], plans).map((t) => [t.title, t.says, t.mine]),
    [
      ['Reports', 'feeds into', true],
      ['Billing v2', 'is needed by', false],
    ],
  )
  assert.deepEqual(
    tiedTo(plans[2], plans).map((t) => t.says),
    ['is superseded by'],
  )
})

test('the planner is told each tied plan in a line with what it is for; nothing when there is none', () => {
  const text = tiesText(plans[3], plans)
  assert.match(text, /This plan supersedes "Old billing": The first try/)
  assert.match(text, /This plan depends on "Billing": Seats and invoices/)
  assert.equal(tiesText({ id: 'x', title: 'Alone' }, plans), '')
})
