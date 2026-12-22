import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PlanStep } from '../../../server/skillPlan.ts'
import { groupSteps } from './planGroups.ts'

const step = (id: string, axis?: PlanStep['axis'], kind: PlanStep['kind'] = 'edit'): PlanStep => ({
  id,
  kind,
  title: id,
  axis,
  confidence: 1,
  hunks: [],
})
const shape = (s: PlanStep[]) => groupSteps(s).map((g) => `${g.id}:${g.steps.map((x) => x.id).join('')}`)

test('a short plan stays a list; a long one is grouped by the score its steps raise, in the plan’s order', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => step(x, 'lean'))
  assert.equal(groupSteps(six).length, 6)
  assert.deepEqual(
    shape([step('p', undefined, 'pointer'), step('x'), step('g', 'fit'), ...six, step('h', 'fit'), step('y')]),
    ['p:p', 'fit:gh', 'lean:abcdef', 'other:xy'],
  )
})
