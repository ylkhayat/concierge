// What the box talks to (subject.ts): what a click selected, else the item open, else the page in general.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GENERAL, keySubject, subjectOf } from './subject.ts'

test('the item open, named from its key', () => {
  assert.deepEqual(keySubject('acme/app#42'), { kind: 'pr', label: 'PR #42' })
  assert.deepEqual(keySubject('AC-200'), { kind: 'ticket', label: 'AC-200' })
  assert.deepEqual(keySubject('stack:acme/app#103'), { kind: 'stack', label: 'Stack app#103' })
  assert.deepEqual(keySubject('stack:ticket:ENG-412'), { kind: 'stack', label: 'Stack ENG-412' })
  assert.deepEqual(keySubject('plan:new'), { kind: 'plan', label: 'New plan' })
  assert.equal(keySubject('plan:p1').kind, 'plan')
  assert.equal(keySubject('design:pr:acme/app#4').kind, 'design')
})
test('the page’s own name wins over the key’s; a selection wins over both; nothing is General', () => {
  assert.equal(subjectOf({ key: 'plan:p1', named: 'Plan: Q1 onboarding' }).label, 'Plan: Q1 onboarding')
  assert.equal(
    subjectOf({ verbs: { dest: 'skills', subject: { kind: 'source', id: 's', label: 'agent-skills' } } }).label,
    'agent-skills',
  )
  assert.deepEqual(subjectOf({}), GENERAL)
  assert.deepEqual(subjectOf({ verbs: { dest: 'skills' } }), GENERAL)
})
