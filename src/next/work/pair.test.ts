import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Intent, Understanding } from '../../../server/card.ts'
import { clauseOf, pairUp, sectionsOf, subjectOf, talkingPoints } from './pair.ts'

const intent: Intent = {
  status: 'x', problem: 'Teams removed members to save money and lost their data and history.',
  chosen: { label: 'A paused state on the seat', why: 'Keeps the member data while billing stops from the next cycle.' },
  setAside: [{ label: 'Deleting the member', why: 'loses their history' }], open: ['Should a paused seat keep its add-ons?'], watch: [], sources: [],
}
const und: Understanding = {
  status: 'y', edges: ['Add-ons on a paused seat are not covered by a test.'],
  points: [
    { text: 'An admin pauses the seat: member data kept, no sign-in, not billed from the next cycle.' },
    { label: 'Billing', text: '`server/billing/invoice.ts` skips a paused seat when the cycle is billed.', file: 'server/billing/invoice.ts' },
    { label: 'Sign-in', text: 'notify.ts and the sign-in check read pausedAt.', file: 'server/notify.ts' },
  ],
}

test('a clause: the first part of a sentence, short', () => {
  assert.equal(clauseOf('Teams removed members to save money. And more.'), 'Teams removed members to save money')
  assert.ok(clauseOf('a '.repeat(80)).length <= 91)
})

test('Intent as talking points, numbered, each one short line with its whole text behind it', () => {
  const p = talkingPoints(intent)
  assert.deepEqual(p.map((x) => [x.n, x.id, x.head]), [[1, 'problem', 'Wrong'], [2, 'chosen', 'Decided'], [3, 'aside:0', 'Not'], [4, 'open:0', 'Open']])
  assert.equal(p[1].line, 'A paused state on the seat')
  assert.ok(p[1].full.includes('billing stops'))
})

test('each point points to the sections that explain it; one with no clear match points nowhere', () => {
  const p = talkingPoints(intent), s = sectionsOf(und)
  const { to, from } = pairUp(p, s)
  assert.deepEqual(to.get('chosen'), ['point:0', 'point:1']) // paused, billing, cycle, member data
  assert.ok(to.get('open:0')?.includes('edge:0')) // add-ons on a paused seat
  assert.equal(to.get('aside:0'), undefined) // "Deleting the member: loses their history": nothing explains it
  assert.ok(from.get('point:0')?.includes(2))
})

test('a section says its subject (its step, file or first noun phrase), never just "How"; no two read the same', () => {
  const s = sectionsOf(und)
  assert.deepEqual(s.map((x) => [x.kind, x.subject]), [['For people', 'Admin'], ['How', 'Billing'], ['How', 'Sign-in'], ['Not covered', 'Add-ons']])
  const how = sectionsOf({ status: 'y', edges: [], points: [{ text: 'Intro.' },
    { text: 'The saved history is kept for each meeting.' }, { text: '`meeting_progress.py` counts the steps.', file: 'svc/meeting_progress.py' },
    { text: 'It writes the row.', file: 'a/x.py' }, { text: 'It writes the row.', file: 'b/y.py' }] })
  assert.deepEqual(how.slice(1).map((x) => x.subject), ['Saved history', 'meeting_progress.py', 'x.py', 'y.py'])
  assert.equal(subjectOf('Paused seats are not billed.'), 'Paused seats')
})
